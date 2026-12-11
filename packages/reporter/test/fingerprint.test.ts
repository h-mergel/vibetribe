import { createHash } from "node:crypto";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { reporterBuild } from "../build.mjs";

/**
 * Fingerprint of the reporter the plugin carries (`__REPORTER_SOURCE__`). Setup compares the
 * installed `~/.vibetribe/reporter.mjs` byte for byte with it, so any change to the bundle shows
 * "Update hooks" to every user after the plugin update. Change this value only on purpose, and
 * say so in the release notes.
 */
const REPORTER_SHA256 = "c91a2af1f77c7aa5133e32b845ec11da366de990babe2e2974619e890822851c";

describe("reporter bundle", () => {
  it("changes only on purpose: every change asks all users to update their hooks", async () => {
    const out = await build({ ...reporterBuild, write: false });
    const text = out.outputFiles?.[0]?.text ?? "";
    expect(createHash("sha256").update(text).digest("hex")).toBe(REPORTER_SHA256);
  }, 30_000);
});
