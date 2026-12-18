import { existsSync } from "node:fs";
import {
  detectGitBash,
  execText,
  install,
  type SetupEnv,
  SetupError,
  type SetupState,
  setupState,
  uninstall,
} from "@vibetribe/reporter/setup";

/** What one setup step reports to the property inspector (a type: it travels as JSON). */
export type SetupResult = {
  ok: boolean;
  text: string;
};

/** The hosts whose hooks the plugin sets up itself (WSL goes through `wsl.ts`). */
export type HostSetupPlatform = "win32" | "darwin";

/** Claude Code's hooks on this Windows or Mac user: read the state, install, remove. */
export interface HostSetup {
  state(): SetupState;
  install(): SetupResult;
  uninstall(): SetupResult;
}

export interface HostSetupOptions {
  platform: HostSetupPlatform;
  home: string;
  /** the reporter bundle the plugin carries */
  reporterSource: string;
  /** the opencode plugin the plugin carries */
  opencodeSource: string;
  /** the Node running the plugin (Stream Deck's) and its version; the hooks run a copy of it */
  nodePath: string;
  nodeVersion: string;
  log: (line: string) => void;
  /** Seam: Git Bash for a displaced statusline, Windows only; defaults to the real lookup */
  gitBash?: () => string | null;
  now?: () => Date;
}

/** The reporter's own setup, run inside the plugin; failures come back as text, never thrown. */
export function hostSetup(o: HostSetupOptions): HostSetup {
  const windows = o.platform === "win32";
  const where = windows ? "Windows" : "this Mac";
  const gitBash = windows
    ? (o.gitBash ??
      (() =>
        detectGitBash({ platform: "win32", env: process.env, exists: existsSync, exec: execText })))
    : () => null;
  const env = (): SetupEnv => ({
    home: o.home,
    platform: o.platform,
    distro: null,
    nodePath: o.nodePath,
    copyNode: { version: o.nodeVersion },
    reporterSource: o.reporterSource,
    opencodeSource: o.opencodeSource,
    windowsHome: null,
    now: o.now?.() ?? new Date(),
    log: o.log,
    gitBash,
  });
  const run = (step: (e: SetupEnv) => void, done: string): SetupResult => {
    try {
      step(env());
      return { ok: true, text: done };
    } catch (err) {
      o.log(`setup failed: ${err instanceof Error ? err.message : String(err)}`);
      return {
        ok: false,
        text: err instanceof SetupError ? err.message : `Setup failed: ${String(err)}`,
      };
    }
  };
  return {
    state: () => setupState(o.home, o.reporterSource, o.opencodeSource),
    install: () => run(install, `Hooks installed for Claude Code on ${where}.`),
    uninstall: () => run(uninstall, `Hooks removed from Claude Code on ${where}.`),
  };
}
