import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const text = readFileSync(
  fileURLToPath(new URL("../../../docs/marketplace/listing-ci.md", import.meta.url)),
  "utf8",
);
const section = (heading: string): string =>
  new RegExp(`## ${heading}\\n\\n([\\s\\S]*?)(?=\\n## |$)`).exec(text)?.[1]?.trim() ?? "";

describe("CI listing", () => {
  it("has VibeTribe in its name", () => {
    expect(section("Name")).toContain("VibeTribe");
  });

  it("keeps the long description within the Maker Console's 4000 characters", () => {
    const long = section("Long description");
    expect(long.length).toBeGreaterThan(500);
    expect(long.length).toBeLessThanOrEqual(4000);
  });

  it("links to VibeTribe Code, names the install order, the update for existing users and the reused GitLab setup", () => {
    const long = section("Long description");
    expect(long).toContain("VibeTribe Code");
    expect(long).toMatch(/install VibeTribe Code first/i);
    expect(long).toMatch(/update it to VibeTribe Code 2\.0 first/i);
    expect(long).toMatch(/GitLab setup/);
  });
});
