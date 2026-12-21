/** Plugin UUID; the .sdPlugin directory carries the same name. Not inside Code's namespace. */
export const PLUGIN_UUID = "dev.h2k.vibetribe-ci";

export type CiRole = "pipelines" | "pipeline";

/** One Stream Deck action per key role; the manifest lists exactly these. */
export const ACTION_UUIDS: Record<CiRole, string> = {
  pipelines: `${PLUGIN_UUID}.pipelines`,
  pipeline: `${PLUGIN_UUID}.pipeline`,
};

/** `Name` of the manifest's profile entry; `switchToProfile` takes exactly this string. */
export const CI_PROFILE = "profiles/VibeTribe CI";
