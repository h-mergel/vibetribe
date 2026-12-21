import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { vibetribeDir } from "../config";
import { parseSettings, settingsPath } from "./install";
import { opencodeState } from "./opencode";
import { ourHookCommands } from "./settings";

/**
 * `missing`: settings.json lacks some of our hooks or our statusline (or cannot be read);
 * `outdated`: they are in place, but ~/.vibetribe/reporter.mjs is not `reporterSource`, a hook's
 * node is gone or opencode lacks our current plugin; `installed`: setup would change nothing that matters.
 */
export type SetupState = "missing" | "outdated" | "installed";

/** Each tool on one host; opencode null: it never ran there, so setup leaves it alone. */
export type ToolStates = { claude: SetupState; opencode: SetupState | null };

/** The host's state for its buttons and the status key: Claude Code's, unless opencode lags behind it. */
export function overallState(t: ToolStates): SetupState {
  return t.claude === "installed" && (t.opencode === "missing" || t.opencode === "outdated")
    ? "outdated"
    : t.claude;
}

/** Read-only: what setup would find on this host, per tool. */
export function toolStates(
  home: string,
  reporterSource: string,
  opencodeSource: string,
  exists: (path: string) => boolean = existsSync,
): ToolStates {
  return {
    claude: claudeState(home, reporterSource, exists),
    opencode: opencodeState(home, opencodeSource),
  };
}

/** Read-only: what setup would find on this host. */
export function setupState(
  home: string,
  reporterSource: string,
  opencodeSource: string,
  exists: (path: string) => boolean = existsSync,
): SetupState {
  return overallState(toolStates(home, reporterSource, opencodeSource, exists));
}

function claudeState(
  home: string,
  reporterSource: string,
  exists: (path: string) => boolean,
): SetupState {
  let settings: string | null;
  try {
    const path = settingsPath(home);
    settings = existsSync(path) ? readFileSync(path, "utf8") : null;
  } catch {
    return "missing";
  }
  let copy: string | null;
  try {
    copy = readFileSync(reporterCopyPath(home), "utf8");
  } catch {
    copy = null;
  }
  return stateOfFiles(settings, copy, reporterSource, exists);
}

export const reporterCopyPath = (home: string): string => join(vibetribeDir(home), "reporter.mjs");

/** The state from the two files' contents, for callers that read them another way; null: no file. */
export function stateOfFiles(
  settings: string | null,
  copy: string | null,
  reporterSource: string,
  exists: (path: string) => boolean,
): SetupState {
  let commands: string[] | null;
  try {
    commands = settings === null ? null : ourHookCommands(parseSettings(settings, "settings"));
  } catch {
    return "missing";
  }
  if (!commands) return "missing";
  return copy === reporterSource && commands.every((c) => exists(c)) ? "installed" : "outdated";
}
