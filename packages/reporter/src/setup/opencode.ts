import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { writeTextIfChanged } from "./fsops";
import type { SetupState } from "./state";

const configDir = (home: string): string => join(home, ".config", "opencode");

/** opencode loads every file of this folder as a plugin, on every platform. */
export const opencodePluginPath = (home: string): string =>
  join(configDir(home), "plugins", "vibetribe.js");

/**
 * Folders whose presence shows that opencode has run, relative to the home folder; the same as
 * `hasOpencode`, which keeps its own form so the reporter bundle stays byte-identical.
 */
export const OPENCODE_DIRS = [".config/opencode", ".local/share/opencode"] as const;

/** opencode has run on this host. */
const hasOpencode = (home: string): boolean =>
  existsSync(configDir(home)) || existsSync(join(home, ".local", "share", "opencode"));

/** null: opencode never ran there; `plugin`: our plugin file's text, null when it is absent. */
export function opencodeStateOf(
  present: boolean,
  plugin: string | null,
  source: string,
): SetupState | null {
  if (!present) return null;
  if (plugin === null) return "missing";
  return plugin === source ? "installed" : "outdated";
}

export function opencodeState(home: string, source: string): SetupState | null {
  let plugin: string | null;
  try {
    plugin = readFileSync(opencodePluginPath(home), "utf8");
  } catch {
    plugin = null;
  }
  return opencodeStateOf(hasOpencode(home), plugin, source);
}

export function installOpencode(home: string, source: string, log: (line: string) => void): void {
  if (!hasOpencode(home)) return;
  const path = opencodePluginPath(home);
  writeTextIfChanged(path, source);
  log(`opencode plugin: ${path}`);
}

export function uninstallOpencode(home: string, log: (line: string) => void): void {
  const path = opencodePluginPath(home);
  if (!existsSync(path)) return;
  rmSync(path);
  log(`opencode plugin removed: ${path}`);
}
