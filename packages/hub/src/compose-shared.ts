import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { BackgroundPorts } from "./background/keeper";
import { codeOf, skipped } from "./doctor/check";
import { checkDesktop } from "./doctor/desktop";
import { checkPortFile } from "./doctor/hub";
import { writeFileAtomic } from "./files";
import { DesktopFocus, desktopSessionRoots } from "./focus/desktop";
import { desktopConfigFiles, readDesktopPins } from "./pins/desktop";
import { fetchRemoteSessions } from "./remote/api";
import type { HubConfig } from "./runtime";
import { nodeDirPort } from "./sessions/ports";
import type { SessionSource } from "./sessions/sources";
import { parseClaudeVersion } from "./usage/cli";
import type { TokenRefresher } from "./usage/refresh";
import { type Credentials, fetchUsage, parseUsageCache } from "./usage/usage";

/**
 * Where the hub listens when DEFAULT_PORT cannot be bound. WSL's mirrored networking reserves a
 * 4096-port block on the Windows side that moves between WSL starts (seen: 40525–44620 and
 * 44620–48715). These ports lie below Windows' dynamic range (49152–65535) and 6000 apart, so one
 * such block covers at most one of them.
 */
export const FALLBACK_PORTS: readonly number[] = [37710, 31710, 25710];

/** The claude-code version in the User-Agent header until `claude --version` has answered. */
export const FALLBACK_VERSION = "2.1.287";

/** <home>/.vibetribe: the token setup wrote and the port file the reporters read. */
export const vibetribeDir = (home: string): string => join(home, ".vibetribe");

/** The saved background jobs: read once at start (missing file = null), replaced atomically on every change. */
export function backgroundFilePorts(path: string): BackgroundPorts {
  return {
    load: async () => {
      try {
        return await readFile(path, "utf8");
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw err;
      }
    },
    save: (text) => writeFileAtomic(path, text),
  };
}

/** The `claude …` part of the start summary: the path found, or why there is none. */
export const claudeSummary = (exe: string | null, off: boolean): string =>
  `claude ${off ? "off (VIBETRIBE_NO_ACCOUNT)" : (exe ?? "not found")}`;

/**
 * The claude-code version for the User-Agent header: the fallback until `runVersion` answers.
 * Only feeds a header, so the lookup is never awaited; a failure is logged once.
 */
export function claudeVersion(
  exe: string | null,
  runVersion: (exe: string) => Promise<string>,
  log: (line: string) => void,
): () => string {
  let version = FALLBACK_VERSION;
  if (exe) {
    runVersion(exe).then(
      (out) => {
        version = parseClaudeVersion(out) ?? FALLBACK_VERSION;
      },
      (err) => {
        log(`claude --version failed (${String(err)}); keeping ${FALLBACK_VERSION}`);
      },
    );
  }
  return () => version;
}

/** The platform-specific parts of a hub's wiring. */
export interface SharedHubParts {
  home: string;
  port: number;
  /** The ingress token; null when setup has not run (ingress then closed). */
  token: string | null;
  sources: SessionSource[];
  /** Read on every usage, remote and refresh request. */
  readCredentials: () => Promise<Credentials | null>;
  refresher: TokenRefresher;
  /** Usage cache and background jobs live here. */
  dataDir: string;
  portFile: string;
  /** Claude Desktop's possible folders, in order. */
  desktopDirs: string[];
  version: () => string;
  log: (line: string) => void;
}

/** What both platforms wire the same way: usage, remote, background file, pins, focus, drift, port file. */
export function sharedHubConfig(p: SharedHubParts): HubConfig {
  const cachePath = join(p.dataDir, "usage-cache.json");
  const dirs = p.desktopDirs;
  const focus = new DesktopFocus(desktopSessionRoots(dirs), nodeDirPort);
  return {
    port: p.port,
    fallbackPorts: FALLBACK_PORTS,
    // the reporters read it next to the token, in WSL through /mnt/c
    savePort: (bound) => writeFileAtomic(p.portFile, String(bound)),
    // a random token keeps the ingress closed when setup never ran (createIngress refuses "")
    token: p.token ?? randomUUID(),
    tokenMissing: p.token === null,
    sources: p.sources,
    usage: {
      refresher: p.refresher,
      ports: {
        readCredentials: p.readCredentials,
        fetchUsage: (accessToken) => fetchUsage(accessToken, p.version()),
        loadCache: async () => {
          try {
            return parseUsageCache(await readFile(cachePath, "utf8"));
          } catch {
            return null;
          }
        },
        saveCache: (input, at) => writeFileAtomic(cachePath, JSON.stringify({ input, at })),
      },
    },
    // same read-only credentials as the usage poller; the token never leaves the request
    remote: {
      ports: {
        readCredentials: p.readCredentials,
        fetchSessions: (accessToken) => fetchRemoteSessions(accessToken, p.version()),
      },
    },
    background: backgroundFilePorts(join(p.dataDir, "background.json")),
    // Claude Desktop's own state: only ever read
    pins: () => readDesktopPins(desktopConfigFiles(dirs), (path) => readFile(path, "utf8")),
    focus: (ids) => focus.focusedAt(ids),
    // the part of `pnpm drift` that needs neither tokens nor WSL
    drift: async (bound) => [
      ...(await checkDesktop({ dirs, home: p.home, fs: nodeDirPort, now: Date.now() })),
      await readFile(p.portFile, "utf8").then(
        (text) => checkPortFile(text, bound),
        (err) =>
          codeOf(err) === "ENOENT"
            ? checkPortFile(null, bound)
            : skipped("port file", `unreadable right now (${codeOf(err)})`),
      ),
    ],
    log: p.log,
  };
}
