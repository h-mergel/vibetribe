import { join } from "node:path";
import { dataDirOf } from "./compose";

export type Platform = "windows" | "mac";

/**
 * VIBETRIBE_PLATFORM=windows|mac overrides the automatic choice (darwin → mac, else windows).
 * Another non-empty value gives a warning for the caller to log, like `parsePort`.
 */
export function platformOf(
  nodePlatform: string,
  env: NodeJS.ProcessEnv,
): { platform: Platform; warning: string | null } {
  const auto: Platform = nodePlatform === "darwin" ? "mac" : "windows";
  const raw = env.VIBETRIBE_PLATFORM;
  if (raw === undefined || raw === "") return { platform: auto, warning: null };
  if (raw === "windows" || raw === "mac") return { platform: raw, warning: null };
  return {
    platform: auto,
    warning: `ignoring invalid VIBETRIBE_PLATFORM "${raw}", using ${auto}`,
  };
}

/** ~/Library/Application Support/vibetribe — the Mac counterpart of %APPDATA%\vibetribe. */
export function macDataDirOf(home: string): string {
  return join(home, "Library", "Application Support", "vibetribe");
}

export function dataDirFor(platform: Platform, env: NodeJS.ProcessEnv, home: string): string {
  return platform === "mac" ? macDataDirOf(home) : dataDirOf(env, home);
}
