import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const text = readFileSync(
  fileURLToPath(new URL("../../../docs/marketplace/listing.md", import.meta.url)),
  "utf8",
);
const section = (heading: string): string =>
  new RegExp(`## ${heading}\\n\\n([\\s\\S]*?)(?=\\n## |$)`).exec(text)?.[1]?.trim() ?? "";

describe("Code listing", () => {
  it("is named VibeTribe Code", () => {
    expect(section("Name")).toBe("VibeTribe Code");
  });

  it("keeps the long description within the Maker Console's 4000 characters", () => {
    const long = section("Long description");
    expect(long.length).toBeGreaterThan(500);
    expect(long.length).toBeLessThanOrEqual(4000);
  });

  it("points to VibeTribe CI and no longer describes GitLab features", () => {
    const long = section("Long description");
    expect(long).toContain("VibeTribe CI");
    expect(long).not.toMatch(/personal access token|DPAPI|pipelines with their own live key/);
  });

  it("opens the release notes with 2.0.0.0 and names the leftover token", () => {
    expect(text.indexOf("## Release notes 2.0.0.0")).toBeGreaterThan(-1);
    expect(text.indexOf("## Release notes 2.0.0.0")).toBeLessThan(
      text.indexOf("## Release notes 1.3.3.0"),
    );
    expect(section("Release notes 2.0.0.0")).toContain("dev.h2k.vibetribe.gitlab");
  });

  it("tells users that placed Pipelines keys stop working and names the new features", () => {
    const notes = section("Release notes 2.0.0.0");
    expect(notes).toMatch(/Pipelines and Pipeline keys[^.]*stop working/i);
    expect(notes).toContain("VibeTribe CI keys");
    expect(notes).not.toMatch(/nothing changes/i);
    expect(notes).toMatch(/web client/i);
    expect(notes).toMatch(/seen/i);
    expect(notes).toMatch(/arrow/i);
    expect(notes).toContain("gitlab-settings.json");
  });
});
