import { describe, expect, it } from "vitest";
import { type BundledProfile, profileFor } from "../src/bundled-profile";

const profile = (entry: string, deviceType: number): BundledProfile<"a"> => ({
  entry,
  displayName: entry,
  deviceType,
  layout: [["back", "a"]],
  seed: entry,
});

describe("profileFor", () => {
  const profiles = [profile("profiles/A", 0), profile("profiles/A", 2), profile("profiles/B", 0)];

  it("finds the profile only for its entry and device type", () => {
    expect(profileFor(profiles, "profiles/A", 0)).toBe(profiles[0]);
    expect(profileFor(profiles, "profiles/A", 2)).toBe(profiles[1]);
    expect(profileFor(profiles, "profiles/B", 0)).toBe(profiles[2]);
  });

  it("returns null for an unknown entry, an unknown or a missing device type", () => {
    expect(profileFor(profiles, "profiles/Other", 0)).toBeNull();
    expect(profileFor(profiles, "profiles/B", 2)).toBeNull();
    expect(profileFor(profiles, "profiles/A", undefined)).toBeNull();
  });
});
