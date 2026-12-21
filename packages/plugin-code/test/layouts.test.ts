import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deviceOfType } from "@vibetribe/deck";
import { describe, expect, it } from "vitest";
import { PLUGIN_UUID } from "../src/ids";
import { PROFILES } from "../src/layouts";

describe("bundled profiles", () => {
  it("every profile layout fits its device", () => {
    for (const p of PROFILES) {
      const device = deviceOfType(p.deviceType);
      expect(device, p.entry).not.toBeNull();
      expect(p.layout).toHaveLength(device?.rows ?? -1);
      for (const row of p.layout) expect(row).toHaveLength(device?.columns ?? -1);
    }
  });

  it("names the profiles explicitly", () => {
    expect(PROFILES.map((p) => p.displayName)).toEqual(["VibeTribe"]);
  });

  it("manifest Profiles match the layouts", () => {
    const dir = fileURLToPath(new URL(`../${PLUGIN_UUID}.sdPlugin`, import.meta.url));
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as {
      Profiles: { Name: string; DeviceType: number }[];
    };
    expect(manifest.Profiles.map((p) => [p.Name, p.DeviceType])).toEqual(
      PROFILES.map((p) => [p.entry, p.deviceType]),
    );
  });
});
