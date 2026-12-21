import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { noAccount } from "../src/account";
import { hubPlatform } from "../src/hub-platform";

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
