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
  it("on a Mac: an opener, hook setup and an inspector with hooks", () => {
    vi.stubGlobal("__REPORTER_SOURCE__", "// reporter");
    vi.stubGlobal("__OPENCODE_SOURCE__", "// opencode");
    const home = temp();
    const p = pluginPlatform(hubPlatform("mac", {}, home));
    const log = () => {};
    expect(p.hub.name).toBe("mac");
    // built only, never opened: /usr/bin/open would start
    expect(typeof p.opener(log)?.open).toBe("function");
    // built and read only, never installed: the home is a temporary folder
    expect(p.setup({ home, log })?.state()).toEqual({ claude: "missing", opencode: null });
    expect(p.inspector).toEqual({ platform: "mac", hooks: true });
    // building the platform runs nothing
    expect(run.execFile).not.toHaveBeenCalled();
    expect(run.spawn).not.toHaveBeenCalled();
  });

  it("on Windows: an opener and an inspector with hooks", () => {
    const home = temp();
    const p = pluginPlatform(hubPlatform("windows", { APPDATA: home }, home));
    const log = () => {};
    expect(p.hub.name).toBe("windows");
    // built only, never opened: rundll32 would start
    expect(typeof p.opener(log)?.open).toBe("function");
    expect(p.inspector).toEqual({ platform: "windows", hooks: true });
  });
});
