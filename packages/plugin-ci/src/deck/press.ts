import { type PressKind, profileFor } from "@vibetribe/deck";
import { CI_PROFILE } from "../ids";
import { PROFILES } from "../layouts";
import type { CiKeyPlacement } from "./keys";
import { type CiState, pipelinesBlocked } from "./tiles";

/**
 * What a press asks the composition to do. `switch_profile` without a profile returns to the
 * previous one; `no_profile` is a live key on a device without the bundled profile.
 */
export type CiCommand =
  | { type: "open_pipeline"; unitId: string }
  | { type: "pipeline_seen"; unitId: string }
  | { type: "switch_profile"; keyId: string; device: string; profile?: string }
  | { type: "no_profile"; keyId: string; device: string };

/** `shown` is the unit of the key's last accepted image: a press acts on what the user saw. */
export function ciKeyPress(
  key: CiKeyPlacement,
  kind: PressKind,
  s: CiState,
  shown: string | null,
): CiCommand | null {
  const target = { keyId: key.id, device: key.device };
  if (key.role === "pipelines") {
    if (kind !== "short") return null;
    if (key.back) return { type: "switch_profile", ...target };
    return profileFor(PROFILES, CI_PROFILE, key.deviceType)
      ? { type: "switch_profile", ...target, profile: CI_PROFILE }
      : { type: "no_profile", ...target };
  }
  if (shown === null || pipelinesBlocked(s)) return null;
  if (!s.view?.units.some((u) => u.id === shown)) return null;
  return kind === "short"
    ? { type: "open_pipeline", unitId: shown }
    : { type: "pipeline_seen", unitId: shown };
}
