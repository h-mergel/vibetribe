/**
 * The Mac part of `pnpm drift`: this Mac's Claude Desktop folder, Claude Code's session files,
 * the login in the keychain, the APIs, the hub's port file and the plugin folder. Read-only; the
 * keychain is read only after the dialog-free lock check, and no line carries a token or a value.
 */
import { existsSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import {
  type CheckResult,
  type Credentials,
  changed,
  checkApis,
  checkCredentials,
  checkDesktop,
  checkPortFile,
  checkSessionFiles,
  type DirPort,
  FALLBACK_VERSION,
  type IsUnlocked,
  isProcessAlive,
  keychainStatus,
  macDesktopDirs,
  macStartTimes,
  nodeDirPort,
  ok,
  pickCredentials,
  type ReadSecret,
  type SessionFileText,
  securityReader,
  skipped,
} from "@vibetribe/hub";
import { PORT_FILE } from "@vibetribe/protocol";
import { PLUGIN_UUID } from "../src/ids";
import { gitlabDrift, readGitlabSettings } from "./gitlab-drift";
import { findHub, readText } from "./windows-side";

export interface MacDriftPorts {
  home: string;
  now: number;
  /** Claude Code's version for the API requests */
  version: string;
  fs: DirPort;
  isAlive: (pid: number) => boolean;
  /** `ps` start times in the C locale and UTC (`macStartTimes`) */
  startTimes: (pids: number[]) => Promise<Map<number, string>>;
  isUnlocked: IsUnlocked;
  /** Claude Code's keychain item; called only after `isUnlocked` said true */
  readSecret: ReadSecret;
  fetchImpl?: typeof fetch;
  readText: (path: string) => string | null;
  findHub: (portFile: string | null) => Promise<number | null>;
  exists: (path: string) => boolean;
  gitlab: () => Promise<CheckResult[]>;
}

/** Every `.json` of a sessions folder with its text; none when the folder is missing. */
async function sessionTexts(fs: DirPort, dir: string): Promise<SessionFileText[]> {
  const names = await fs.list(dir).catch((): string[] => []);
  const out: SessionFileText[] = [];
  for (const name of names.filter((n) => n.endsWith(".json"))) {
    const text = await fs.read(join(dir, name)).catch(() => null);
    if (text !== null) out.push({ name, text });
  }
  return out;
}

/**
 * The Mac's session files: a live pid's file belongs to it when its procStart is exactly the text
 * `ps` prints for that pid. Skipped (without the error text, which carries pids) when `ps` fails.
 */
export async function checkMacSessions(
  entries: readonly SessionFileText[],
  isAlive: (pid: number) => boolean,
  startTimes: (pids: number[]) => Promise<Map<number, string>>,
): Promise<CheckResult> {
  const name = "session files (Mac)";
  try {
    return await checkSessionFiles(name, entries, async (pids) => {
      const started = await startTimes(pids.filter((pid) => isAlive(pid)));
      return new Map(
        [...started].map(([pid, start]) => [pid, (procStart: string) => procStart === start]),
      );
    });
  } catch {
    return skipped(name, "process list unavailable");
  }
}

/**
 * Claude Code's login in the keychain, shape only. A locked or unknown keychain is never read
 * (macOS would ask for the password); an item that cannot be read counts as none.
 */
export async function checkKeychainCredentials(o: {
  isUnlocked: IsUnlocked;
  read: ReadSecret;
  now: number;
}): Promise<{ result: CheckResult; credentials: Credentials | null }> {
  const unlocked = await o.isUnlocked().catch(() => false);
  if (!unlocked) return { result: skipped("credentials", "keychain locked"), credentials: null };
  const text = await o.read().catch(() => null);
  const texts = text === null ? [] : [text];
  const credentials = pickCredentials(texts);
  return {
    result: checkCredentials(credentials, texts.length, o.now, "keychain item"),
    credentials,
  };
}

/** The Stream Deck plugin folder `pnpm plugin:deploy` copies to on a Mac. */
export function checkMacPluginFolder(
  home: string,
  exists: (path: string) => boolean = existsSync,
): CheckResult {
  const plugins = join(home, "Library", "Application Support", "com.elgato.StreamDeck", "Plugins");
  return exists(join(plugins, `${PLUGIN_UUID}.sdPlugin`, "manifest.json"))
    ? ok("stream deck plugin", "installed")
    : changed("stream deck plugin", `no manifest.json in Plugins/${PLUGIN_UUID}.sdPlugin`);
}

/** All Mac lines in order; without a usable login nothing is requested. */
export async function macDrift(p: MacDriftPorts): Promise<CheckResult[]> {
  const results = await checkDesktop({
    dirs: macDesktopDirs(p.home),
    home: p.home,
    fs: p.fs,
    now: p.now,
  });
  const sessions = await sessionTexts(p.fs, join(p.home, ".claude", "sessions"));
  results.push(await checkMacSessions(sessions, p.isAlive, p.startTimes));
  const login = await checkKeychainCredentials({
    isUnlocked: p.isUnlocked,
    read: p.readSecret,
    now: p.now,
  });
  results.push(login.result);
  results.push(
    ...(await checkApis({
      credentials: login.credentials,
      now: p.now,
      version: p.version,
      ...(p.fetchImpl ? { fetchImpl: p.fetchImpl } : {}),
    })),
  );
  const portFile = p.readText(join(p.home, ".vibetribe", PORT_FILE));
  results.push(checkPortFile(portFile, await p.findHub(portFile)));
  results.push(checkMacPluginFolder(p.home, p.exists));
  results.push(...(await p.gitlab()));
  return results;
}

/** The real ports of this Mac. */
export function macDriftPorts(): MacDriftPorts {
  const home = homedir();
  return {
    home,
    now: Date.now(),
    version: FALLBACK_VERSION,
    fs: nodeDirPort,
    isAlive: (pid) => isProcessAlive(pid),
    startTimes: (pids) => macStartTimes(pids),
    isUnlocked: keychainStatus(),
    readSecret: securityReader(() => userInfo().username),
    readText,
    findHub,
    exists: existsSync,
    gitlab: () => gitlabDrift({ settings: readGitlabSettings(), home }),
  };
}
