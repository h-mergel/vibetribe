import { readFile } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { PORT_FILE } from "@vibetribe/protocol";
import { noAccount } from "./account";
import { claudeSummary, claudeVersion, sharedHubConfig, vibetribeDir } from "./compose-shared";
import { macDataDirOf } from "./platform";
import { REMOTE_SOURCE } from "./remote/names";
import { type HubConfig, parsePort } from "./runtime";
import { MacSessionSource } from "./sessions/mac-source";
import { isProcessAlive, macStartTimes, nodeDirPort } from "./sessions/ports";
import type { SessionSource } from "./sessions/sources";
import { claudeRunner, findClaudeMac, runClaudeVersion } from "./usage/cli";
import {
  type IsUnlocked,
  KeychainCredentials,
  keychainStatus,
  type ReadSecret,
  securityReader,
} from "./usage/keychain";
import { type RunCommand, TokenRefresher } from "./usage/refresh";
import { startSignInMac } from "./usage/sign-in-mac";
import { pickCredentials } from "./usage/usage";

/** Claude Desktop's folder on a Mac. */
export const macDesktopDirs = (home: string): string[] => [
  join(home, "Library", "Application Support", "Claude"),
];

export interface MacHubOptions {
  log: (line: string) => void;
  /** The ingress token, read once by the caller; null when setup has not run (ingress then closed). */
  token: string | null;
  env?: NodeJS.ProcessEnv;
  home?: string;
  /** The macOS user whose keychain item holds Claude's login; defaults to the current user. */
  account?: string;
  /** Seam: reads Claude's keychain item; defaults to `/usr/bin/security`. Tests inject a fake. */
  readSecret?: ReadSecret;
  /** Seam: the dialog-free lock check; defaults to `keychainStatus`. Tests inject a fake. */
  isUnlocked?: IsUnlocked;
  /** Seam: `ps` start times; defaults to `macStartTimes`. Tests inject a fake. */
  startTimes?: (pids: number[]) => Promise<Map<number, string>>;
  /** Seam: finds `claude`; defaults to `findClaudeMac`. Tests inject a fake. */
  findClaude?: () => string | null;
  /** Seam: asks `claude` for its version; defaults to runClaudeVersion. Tests inject a fake. */
  runVersion?: (exe: string) => Promise<string>;
  /** Seam: runs `claude` with arguments; defaults to claudeRunner. Tests inject a fake. */
  runner?: (exe: string) => RunCommand;
}

export interface MacHubConfig {
  config: HubConfig;
  /** one line for the start log: sources, claude (the port is known only once bound) */
  summary: string;
  /** Starts `claude auth login` in Terminal; null without a `claude` or with VIBETRIBE_NO_ACCOUNT. */
  signIn: (() => boolean) | null;
}

/**
 * Composition of the real Mac adapters (session files, keychain, usage endpoint, CLI refresh).
 * Pure wiring, no loops, no child process: the `claude` lookup only checks files.
 * VIBETRIBE_NO_ACCOUNT=1 skips the lookup and every credentials read.
 */
export async function macHubConfig(o: MacHubOptions): Promise<MacHubConfig> {
  const env = o.env ?? process.env;
  const home = o.home ?? homedir();
  const { port, warning } = parsePort(env.VIBETRIBE_PORT);
  if (warning) o.log(warning);

  const off = noAccount(env);
  const keychain = new KeychainCredentials({
    // userInfo() throws for a uid without a passwd entry: ask only when a real read happens
    read: o.readSecret ?? securityReader(() => o.account ?? userInfo().username),
    isUnlocked: o.isUnlocked ?? keychainStatus(),
    now: Date.now,
    log: o.log,
  });
  const credentialsFile = join(home, ".claude", ".credentials.json");
  async function readCredentials() {
    if (off) return null;
    const texts: string[] = [];
    const secret = await keychain.text();
    if (secret !== null) texts.push(secret);
    try {
      texts.push(await readFile(credentialsFile, "utf8"));
    } catch {
      // Claude Code keeps its login in the keychain; the file is only a fallback
    }
    return pickCredentials(texts);
  }

  const sources: SessionSource[] = [
    new MacSessionSource({
      dir: join(home, ".claude", "sessions"),
      fs: nodeDirPort,
      isAlive: isProcessAlive,
      startTimes: o.startTimes ?? ((pids) => macStartTimes(pids)),
      log: o.log,
    }),
  ];

  const exe = off ? null : (o.findClaude ?? (() => findClaudeMac(home)))();
  const runner = exe ? (o.runner ?? claudeRunner)(exe) : null;
  const refresher = new TokenRefresher({
    // claude reads the keychain itself (a locked one shows a password dialog) and writes the new
    // token there: start it only while unlocked, and the cached text is stale after a run
    run: runner
      ? async (args) => {
          if (!(await keychain.unlocked())) return false;
          const ok = await runner(args);
          keychain.invalidate();
          return ok;
        }
      : async () => false,
    readExpiresAt: async () => (await readCredentials())?.expiresAt ?? null,
    log: o.log,
  });

  return {
    summary: `sources ${[...sources.map((s) => s.name), REMOTE_SOURCE].join(", ")}, ${claudeSummary(exe, off)}`,
    signIn: exe ? () => startSignInMac(exe, home, o.log) : null,
    config: sharedHubConfig({
      home,
      port,
      token: o.token,
      sources,
      readCredentials,
      refresher,
      dataDir: macDataDirOf(home),
      portFile: join(vibetribeDir(home), PORT_FILE),
      desktopDirs: macDesktopDirs(home),
      version: claudeVersion(exe, o.runVersion ?? runClaudeVersion, o.log),
      log: o.log,
    }),
  };
}
