import { describe, expect, it } from "vitest";
import { bundledProfileEntries } from "../scripts/bundled-profile";
import { ACTION_UUIDS, CI_PROFILE, PLUGIN_UUID } from "../src/ids";

const MANIFEST = {
  Version: "1.0.0.0",
  Name: "VibeTribe CI",
  Actions: [
    { UUID: ACTION_UUIDS.pipelines, Name: "Pipelines" },
    { UUID: ACTION_UUIDS.pipeline, Name: "Pipeline" },
  ],
};

const entries = bundledProfileEntries(MANIFEST, CI_PROFILE);
const json = (re: RegExp): unknown[] =>
  entries
    .filter((e) => re.test(e.name) && e.data)
    .map((e) => JSON.parse(e.data?.toString("utf8") ?? ""));

describe("bundled profile", () => {
  it("is an MK.2 profile named VibeTribe CI that needs only this plugin", () => {
    const [pkg] = json(/^package\.json$/) as { RequiredPlugins: string[]; DeviceModel: string }[];
    expect(pkg?.RequiredPlugins).toEqual([PLUGIN_UUID]);
    const [profile] = json(/^Profiles\/[^/]+\.sdProfile\/manifest\.json$/) as { Name: string }[];
    expect(profile?.Name).toBe("VibeTribe CI");
  });

  it("top left is the live key leading back, the other 14 keys are pipeline keys", () => {
    const pages = json(/\/Profiles\/[^/]+\/manifest\.json$/) as {
      Controllers: { Actions: Record<string, { UUID: string; Settings: unknown }> | null }[];
    }[];
    const content = pages.map((p) => p.Controllers[0]?.Actions).find((a) => a);
    expect(Object.keys(content ?? {})).toHaveLength(15);
    for (const [place, a] of Object.entries(content ?? {})) {
      const top = place === "0,0";
      expect([a.UUID, a.Settings], place).toEqual(
        top ? [ACTION_UUIDS.pipelines, { back: true }] : [ACTION_UUIDS.pipeline, {}],
      );
    }
  });

  it("gives the same file for the same declarations", () => {
    expect(bundledProfileEntries(MANIFEST, CI_PROFILE)).toEqual(entries);
  });
});
