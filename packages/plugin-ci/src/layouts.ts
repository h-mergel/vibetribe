import type { BundledProfile } from "@vibetribe/deck";
import { CI_PROFILE, type CiRole } from "./ids";

export const CI_LAYOUT: BundledProfile<CiRole>["layout"] = [
  ["back", "pipeline", "pipeline", "pipeline", "pipeline"],
  ["pipeline", "pipeline", "pipeline", "pipeline", "pipeline"],
  ["pipeline", "pipeline", "pipeline", "pipeline", "pipeline"],
];

export const PROFILES: readonly BundledProfile<CiRole>[] = [
  { entry: CI_PROFILE, displayName: "VibeTribe CI", deviceType: 0, layout: CI_LAYOUT, seed: "ci-" },
];
