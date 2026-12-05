import type { KeyRole } from "./deck/keys";

/** Plugin UUID (spec §13, domain h2k.dev); the .sdPlugin directory carries the same name. */
export const PLUGIN_UUID = "dev.h2k.vibetribe";

/** One Stream Deck action per key role; the manifest lists exactly these. */
export const ACTION_UUIDS: Record<KeyRole, string> = {
  slot: `${PLUGIN_UUID}.slot`,
  inbox: `${PLUGIN_UUID}.inbox`,
  limit5h: `${PLUGIN_UUID}.limit-5h`,
  limitWeek: `${PLUGIN_UUID}.limit-week`,
  extra: `${PLUGIN_UUID}.extra`,
  status: `${PLUGIN_UUID}.status`,
  home: `${PLUGIN_UUID}.home`,
  pipelines: `${PLUGIN_UUID}.pipelines`,
  pipeline: `${PLUGIN_UUID}.pipeline`,
  credits: `${PLUGIN_UUID}.credits`,
};

/** `Name` of the manifest's profile entry; `switchToProfile` takes exactly this string. */
export const BUNDLED_PROFILE = "profiles/VibeTribe";

/** `DeviceType` of that entry: 0 is the 15-key Stream Deck. Other devices have no profile. */
export const BUNDLED_PROFILE_DEVICE_TYPE = 0;

/** `Name` of the second bundled profile (spec §4.3), where the pipeline live key leads. */
export const PIPELINES_PROFILE = "profiles/VibeTribe Pipelines";
