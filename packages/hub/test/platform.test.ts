import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { noAccount } from "../src/account";
import { dataDirOf } from "../src/compose";
import { hubPlatform } from "../src/hub-platform";
import { dataDirFor, macDataDirOf, platformOf } from "../src/platform";

describe("platformOf", () => {
  it("chooses by the node platform", () => {
    expect(platformOf("darwin", {})).toEqual({ platform: "mac", warning: null });
    expect(platformOf("linux", {})).toEqual({ platform: "windows", warning: null });
    expect(platformOf("win32", {})).toEqual({ platform: "windows", warning: null });
  });

  it("lets VIBETRIBE_PLATFORM override", () => {
    expect(platformOf("linux", { VIBETRIBE_PLATFORM: "mac" })).toEqual({
      platform: "mac",
      warning: null,
    });
    expect(platformOf("darwin", { VIBETRIBE_PLATFORM: "windows" })).toEqual({
      platform: "windows",
      warning: null,
    });
  });

  it("warns about another value and falls back to the automatic choice", () => {
    const r = platformOf("darwin", { VIBETRIBE_PLATFORM: "beos" });
    expect(r.platform).toBe("mac");
    expect(r.warning).toContain("VIBETRIBE_PLATFORM");
    expect(r.warning).toContain("beos");
  });

  it("treats an empty value as unset", () => {
    expect(platformOf("linux", { VIBETRIBE_PLATFORM: "" })).toEqual({
      platform: "windows",
      warning: null,
    });
  });
});

describe("data folder", () => {
  it("uses Application Support on the Mac", () => {
    expect(macDataDirOf("/Users/x")).toBe("/Users/x/Library/Application Support/vibetribe");
    expect(dataDirFor("mac", {}, "/Users/x")).toBe(
      "/Users/x/Library/Application Support/vibetribe",
    );
  });

  it("keeps the Windows folder unchanged", () => {
    expect(dataDirFor("windows", { APPDATA: "/r" }, "/h")).toBe(dataDirOf({ APPDATA: "/r" }, "/h"));
  });
});

describe("noAccount", () => {
  it("is on only for exactly 1", () => {
    expect(noAccount({ VIBETRIBE_NO_ACCOUNT: "1" })).toBe(true);
    expect(noAccount({ VIBETRIBE_NO_ACCOUNT: "0" })).toBe(false);
    expect(noAccount({})).toBe(false);
  });
});

describe("hubPlatform", () => {
  const temp = () => mkdtempSync(join(tmpdir(), "vt-platform-"));
  // no account: neither the keychain nor a claude lookup runs
  const env = { VIBETRIBE_NO_ACCOUNT: "1" };

  it("on the Mac: Application Support, no WSL, the Mac's token hint and sessions", async () => {
    const home = temp();
    try {
      const p = hubPlatform("mac", env, home);
      expect(p.name).toBe("mac");
      expect(p.wsl).toBe(false);
      expect(p.dataDir).toBe(join(home, "Library", "Application Support", "vibetribe"));
      expect(p.tokenHint).toBe(
        "VibeTribe: no token at ~/.vibetribe/token, start the Stream Deck plugin once first\n",
      );
      const { config, summary, signIn, wslSource } = await p.hubConfig(() => {}, "t");
      expect(config.sources.map((s) => s.name)).toEqual(["sessions:mac"]);
      expect(summary).toMatch(/^sources sessions:mac, sessions:remote, /);
      expect([signIn, wslSource]).toEqual([null, null]);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("on Windows: the hub as before, with WSL", async () => {
    const home = temp();
    try {
      const p = hubPlatform("windows", { ...env, APPDATA: join(home, "R") }, home);
      expect(p.name).toBe("windows");
      expect(p.wsl).toBe(true);
      expect(p.dataDir).toBe(join(home, "R", "vibetribe"));
      expect(p.tokenHint).toBe(
        "VibeTribe: no token at %USERPROFILE%\\.vibetribe\\token, run `node reporter.mjs setup` first\n",
      );
      const { config, wslSource } = await p.hubConfig(() => {}, "t");
      expect(config.sources.map((s) => s.name)).toEqual(["sessions:win"]);
      expect(wslSource?.("Debian").name).toBe("sessions:wsl:Debian");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
