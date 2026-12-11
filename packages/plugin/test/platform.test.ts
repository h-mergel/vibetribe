import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hubPlatform } from "@vibetribe/hub";
import { afterEach, describe, expect, it, vi } from "vitest";

const run = vi.hoisted(() => ({ execFile: vi.fn(), spawn: vi.fn() }));
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  execFile: run.execFile,
  spawn: run.spawn,
}));

import { KeychainTokenStore } from "../src/gitlab/keychain-store";
import { pluginPlatform } from "../src/platform";

const dirs: string[] = [];
const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), "vt-platform-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  vi.unstubAllGlobals();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("pluginPlatform", () => {
  it("on a Mac: an opener, hook setup, a keychain GitLab token store, an inspector with all", () => {
    vi.stubGlobal("__REPORTER_SOURCE__", "// reporter");
    vi.stubGlobal("__OPENCODE_SOURCE__", "// opencode");
    const home = temp();
    const p = pluginPlatform(hubPlatform("mac", {}, home));
    const log = () => {};
    expect(p.hub.name).toBe("mac");
    // built only, never opened: /usr/bin/open would start
    expect(typeof p.opener(log)?.open).toBe("function");
    // built and read only, never installed: the home is a temporary folder
    expect(p.setup({ home, log })?.state()).toBe("missing");
    // built only, never used: /usr/bin/security and osascript would run
    expect(p.gitlabTokens(home, log)).toBeInstanceOf(KeychainTokenStore);
    expect(p.inspector).toEqual({ platform: "mac", hooks: true, gitlab: true });
    // no lock check, no security: building the store runs nothing
    expect(run.execFile).not.toHaveBeenCalled();
    expect(run.spawn).not.toHaveBeenCalled();
  });

  it("on Windows: an opener, a GitLab token store and an inspector with hooks and GitLab", () => {
    const home = temp();
    const p = pluginPlatform(hubPlatform("windows", { APPDATA: home }, home));
    const log = () => {};
    expect(p.hub.name).toBe("windows");
    // built only, never opened: rundll32 would start
    expect(typeof p.opener(log)?.open).toBe("function");
    expect(p.gitlabTokens(home, log)).not.toBeNull();
    expect(p.inspector).toEqual({ platform: "windows", hooks: true, gitlab: true });
  });
});
