import type { BundledProfile } from "@vibetribe/deck";
import type { KeyRole } from "./deck/keys";
import { BUNDLED_PROFILE } from "./ids";

/** The `back` key is a home key that leads back to the previous profile. */
export const PROFILES: readonly BundledProfile<KeyRole>[] = [
  {
    entry: BUNDLED_PROFILE,
    displayName: "VibeTribe",
    deviceType: 0,
    layout: [
      ["back", "inbox", "limit5h", "limitWeek", "extra"],
      ["status", "slot", "slot", "slot", "slot"],
      ["slot", "slot", "slot", "slot", "slot"],
    ],
    seed: "",
  },
];
