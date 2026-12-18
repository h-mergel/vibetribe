import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { PORT_FILE } from "@vibetribe/protocol";
import { noAccount } from "./account";
import { claudeSummary, claudeVersion, sharedHubConfig, vibetribeDir } from "./compose-shared";
import { REMOTE_SOURCE } from "./remote/names";
import { type HubConfig, parsePort } from "./runtime";
import {
  credentialPaths,
  isProcessAlive,
  nodeDirPort,
  type WslAccess,
  windowsCreationTimes,
  wslAccess,
  wslDefaultDistro,
  wslListProc,
  wslReadStat,
} from "./sessions/ports";
import { type SessionSource, WindowsSessionSource, WslSessionSource } from "./sessions/sources";
import { claudeRunner, runClaudeVersion, startSignIn } from "./usage/cli";
import { findClaudeWindows } from "./usage/find-claude-windows";
import { type RunCommand, TokenRefresher } from "./usage/refresh";
import { pickCredentials } from "./usage/usage";

export { backgroundFilePorts, FALLBACK_PORTS, FALLBACK_VERSION } from "./compose-shared";

const LOG_MAX_BYTES = 1_000_000;
const LOG_KEEP = 5;

/** %APPDATA%, or its default under the profile. */
export const roamingDirOf = (env: NodeJS.ProcessEnv, home: string): string =>
  env.APPDATA ?? join(home, "AppData", "Roaming");

/** %APPDATA%\vibetribe — the only place the hub and the plugin write to (spec §11.1). */
export function dataDirOf(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return join(roamingDirOf(env, home), "vibetribe");
}

/** Claude Desktop's MSIX package; the app's %APPDATA% lives inside it. */
const DESKTOP_PACKAGE = "Claude_pzs8sxrjxfjjc";

/**
 * Claude Desktop's folder: %LOCALAPPDATA%\Claude-Data\<package> since its October 2026 update,
 * before that inside the package's LocalCache (MSIX), else %APPDATA%\Claude.
 */
export const desktopDirs = (env: NodeJS.ProcessEnv, home: string): string[] => {
  const local = env.LOCALAPPDATA ?? join(home, "AppData", "Local");
  return [
    join(local, "Claude-Data", DESKTOP_PACKAGE.toLowerCase()),
    join(local, "Packages", DESKTOP_PACKAGE, "LocalCache", "Roaming", "Claude"),
    join(roamingDirOf(env, home), "Claude"),
  ];
};

/**
 * VIBETRIBE_WSL_DISTRO (`none` switches WSL off without asking wsl.exe), else WSL's default
 * distribution; null without WSL.
 */
export async function wslDistro(
  env: NodeJS.ProcessEnv = process.env,
  findDefault: () => Promise<string | null> = () => wslDefaultDistro(),
): Promise<string | null> {
  const wanted = env.VIBETRIBE_WSL_DISTRO;
  if (wanted === "none") return null;
  return wanted || findDefault();
}

/**
 * Plain rotating log: <name>.log, <name>.1.log … <name>.4.log, 1 MB each. Never logs tokens.
 * Every failure is swallowed: logging must never stop the hub or the plugin.
 */
export function createFileLog(dir: string, name: string): (line: string) => void {
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    // without a log directory the caller still runs; append() fails silently below
  }
  const file = join(dir, `${name}.log`);
  return (line: string): void => {
    try {
      if (existsSync(file) && statSync(file).size > LOG_MAX_BYTES) {
        for (let i = LOG_KEEP - 1; i >= 1; i--) {
          const from = i === 1 ? file : join(dir, `${name}.${i - 1}.log`);
          if (existsSync(from)) renameSync(from, join(dir, `${name}.${i}.log`));
        }
      }
    } catch {
      // a failing rotation must not stop appending
    }
    try {
      appendFileSync(file, `${new Date().toISOString()} ${line}\n`);
    } catch {
      // nothing left to report to
    }
  };
}

/** The ingress token in ~/.vibetribe/token; null while neither setup nor the plugin has written it. */
export function readHubToken(home = homedir()): string | null {
  try {
    return readFileSync(join(vibetribeDir(home), "token"), "utf8").trim() || null;
  } catch {
    return null;
  }
}

export interface WindowsHubOptions {
  log: (line: string) => void;
  /** The ingress token, read once by the caller; null when setup has not run (ingress then closed). */
  token: string | null;
  env?: NodeJS.ProcessEnv;
  home?: string;
  /** Seam: finds claude.exe; defaults to `findClaudeWindows`. Tests inject a fake. */
  findExe?: () => string | null;
  /** Seam: only the PATH part of the default lookup. */
  onPath?: () => string | null;
  /** Seam: opens the sign-in window; defaults to startSignIn. */
  openSignIn?: (exe: string, log: (line: string) => void) => boolean;
  /** Seam: runs claude.exe for the token refresh; defaults to claudeRunner. */
  runClaude?: (exe: string) => RunCommand;
  /** Seam: asks claude.exe for its version; defaults to runClaudeVersion. Tests inject a fake. */
  runVersion?: (exe: string) => Promise<string>;
}

export interface WindowsHubConfig {
  config: HubConfig;
  /** one line for the start log: sources, claude.exe (the port is known only once bound) */
  summary: string;
  /**
   * The session source of a WSL distribution found after the start (`wslDistro` can take 15 s);
   * from then on its credentials count too. Call once, then hand it to `RunningHub.addSource`.
   */
  wslSource(distro: string): SessionSource;
  /**
   * Opens `claude auth login` in a window of its own; false while there is no claude.exe. Null with
   * VIBETRIBE_NO_ACCOUNT.
   */
  signIn: (() => boolean) | null;
}

/**
 * Composition of the real Windows adapters (session files, WSL, usage endpoint, CLI refresh);
 * shared by the standalone hub (main.ts) and the Stream Deck plugin. Pure wiring, no loops. The
 * plugin must reach `streamDeck.connect()` quickly: only the lookup of claude.exe runs here (at
 * most 5 s); `claude --version` and every WSL call run later. VIBETRIBE_NO_ACCOUNT=1 skips the lookup
 * and every credentials read.
 */
export async function windowsHubConfig(o: WindowsHubOptions): Promise<WindowsHubConfig> {
  const env = o.env ?? process.env;
  const home = o.home ?? homedir();
  const { port, warning } = parsePort(env.VIBETRIBE_PORT);
  if (warning) o.log(warning);

  const off = noAccount(env);
  let wsl: WslAccess | null = null;
  // reads `wsl` at call time: once `wslSource` has set it, WSL's credentials count too
  async function readCredentials() {
    if (off) return null;
    const paths = await credentialPaths(home, wsl);
    const texts: string[] = [];
    for (const path of paths) {
      try {
        texts.push(await readFile(path, "utf8"));
      } catch {
        // missing or unreadable: the other file may still hold a token
      }
    }
    return pickCredentials(texts);
  }

  const sources: SessionSource[] = [
    new WindowsSessionSource({
      dir: join(home, ".claude", "sessions"),
      fs: nodeDirPort,
      isAlive: isProcessAlive,
      creationTimes: windowsCreationTimes,
    }),
  ];

  const dirs = desktopDirs(env, home);
  const findExe =
    o.findExe ?? (() => findClaudeWindows({ home, desktopDirs: dirs, onPath: o.onPath }));
  const lookUp = () => (off ? null : findExe());
  // the start log and the version only; sign-in and refresh look again
  const exe = lookUp();
  const refresher = new TokenRefresher({
    // without claude.exe there is nothing to refresh with; the deck then shows "Sign in"
    run: async (args) => {
      const current = lookUp();
      return current ? (o.runClaude ?? claudeRunner)(current)(args) : false;
    },
    readExpiresAt: async () => (await readCredentials())?.expiresAt ?? null,
    log: o.log,
  });

  return {
    summary: `sources ${[...sources.map((s) => s.name), REMOTE_SOURCE].join(", ")}, ${claudeSummary(exe, off)}`,
    signIn: off
      ? null
      : () => {
          const current = lookUp();
          return current !== null && (o.openSignIn ?? startSignIn)(current, o.log);
        },
    wslSource: (distro) => {
      wsl = wslAccess(distro, env);
      return new WslSessionSource({
        ...wsl,
        fs: nodeDirPort,
        listProc: wslListProc(distro),
        readStat: wslReadStat(distro),
      });
    },
    config: sharedHubConfig({
      home,
      port,
      token: o.token,
      sources,
      readCredentials,
      refresher,
      dataDir: dataDirOf(env, home),
      portFile: join(vibetribeDir(home), PORT_FILE),
      desktopDirs: dirs,
      version: claudeVersion(exe, o.runVersion ?? runClaudeVersion, o.log),
      log: o.log,
    }),
  };
}
