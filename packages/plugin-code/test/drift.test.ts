import { ok, skipped } from "@vibetribe/infra";
import { describe, expect, it } from "vitest";
import { driftChecks } from "../scripts/drift";

describe("driftChecks", () => {
  const deps = {
    windows: async () => [ok("ports", "43710 free")],
    mac: async () => [skipped("credentials", "keychain locked")],
  };

  it("runs the Windows checks on Windows and the Mac checks on a Mac, never both", async () => {
    expect(await driftChecks("windows", deps)).toEqual([ok("ports", "43710 free")]);
    expect(await driftChecks("mac", deps)).toEqual([skipped("credentials", "keychain locked")]);
  });
});
