import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { writeTextIfChanged } from "./fsops";

const configDir = (home: string): string => join(home, ".config", "opencode");

/** opencode loads every file of this folder as a plugin, on every platform. */
export const opencodePluginPath = (home: string): string =>
  join(configDir(home), "plugins", "vibetribe.js");

/** opencode has run on this host. */
const hasOpencode = (home: string): boolean =>
  existsSync(configDir(home)) || existsSync(join(home, ".local", "share", "opencode"));

/** False when opencode is here without exactly this plugin. */
export function opencodeCurrent(home: string, source: string): boolean {
  if (!hasOpencode(home)) return true;
  try {
    return readFileSync(opencodePluginPath(home), "utf8") === source;
  } catch {
    return false;
  }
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
