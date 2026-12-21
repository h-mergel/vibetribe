import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { opencodePluginSource } from "../build.mjs";
import { install, type SetupEnv, uninstall } from "../src/setup/install";
import { OPENCODE_DIRS, opencodeStateOf } from "../src/setup/opencode";
import { overallState, setupState, toolStates } from "../src/setup/state";

const PLUGIN = "// opencode plugin";

function env(withOpencode: string | null): SetupEnv {
  const home = mkdtempSync(join(tmpdir(), "vt-oc-"));
  if (withOpencode) mkdirSync(join(home, withOpencode), { recursive: true });
  return {
    home,
    platform: "win32",
    distro: null,
    nodePath: process.execPath,
    reporterSource: "// reporter",
    opencodeSource: PLUGIN,
    windowsHome: null,
    now: new Date(0),
    randomToken: () => "c".repeat(64),
    log: () => {},
    gitBash: () => null,
  };
}
const path = (e: SetupEnv) => join(e.home, ".config", "opencode", "plugins", "vibetribe.js");
const state = (e: SetupEnv) => setupState(e.home, "// reporter", PLUGIN);
const tools = (e: SetupEnv) => toolStates(e.home, "// reporter", PLUGIN);

describe("opencode in setup", () => {
  it.each(OPENCODE_DIRS)("installs the plugin where %s shows opencode", (dir) => {
    const e = env(dir);
    install(e);
    expect(readFileSync(path(e), "utf8")).toBe(PLUGIN);
    expect(state(e)).toBe("installed");
  });

  it("leaves a machine without opencode alone", () => {
    const e = env(null);
    install(e);
    expect(existsSync(join(e.home, ".config"))).toBe(false);
    expect(state(e)).toBe("installed");
  });

  it("asks for an update when opencode came later or the plugin changed", () => {
    const e = env(null);
    install(e);
    mkdirSync(join(e.home, ".config", "opencode"), { recursive: true });
    expect(state(e)).toBe("outdated");
    install(e);
    writeFileSync(path(e), "// older");
    expect(state(e)).toBe("outdated");
  });

  it("removes the plugin, also without Claude Code settings", () => {
    const installed = env(".config/opencode");
    install(installed);
    uninstall(installed);
    expect(existsSync(path(installed))).toBe(false);

    const bare = env(".config/opencode");
    mkdirSync(dirname(path(bare)), { recursive: true });
    writeFileSync(path(bare), PLUGIN);
    uninstall(bare);
    expect(existsSync(path(bare))).toBe(false);
  });
});

describe("the built plugin file", () => {
  it("is a plain object opencode 2 loads, with an idle plugin for opencode 1", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "vt-oc-file-")), "vibetribe.mjs");
    writeFileSync(file, opencodePluginSource);
    const mod = await import(/* @vite-ignore */ pathToFileURL(file).href);
    expect(Object.keys(mod)).toEqual(["default"]);
    expect(mod.default.id).toBe("vibetribe");
    expect(mod.default.setup).toBeTypeOf("function");
    // opencode 2 refuses a function as the export
    expect(mod.default).toBeTypeOf("object");
    expect(await mod.default.server()).toEqual({});
  });
});

describe("setup state per tool", () => {
  it("judges opencode by whether it is there and what its plugin file says", () => {
    expect(opencodeStateOf(false, null, PLUGIN)).toBeNull();
    expect(opencodeStateOf(true, null, PLUGIN)).toBe("missing");
    expect(opencodeStateOf(true, "// older", PLUGIN)).toBe("outdated");
    expect(opencodeStateOf(true, PLUGIN, PLUGIN)).toBe("installed");
  });

  it("keeps Claude Code and opencode apart", () => {
    const e = env(".local/share/opencode");
    expect(tools(e)).toEqual({ claude: "missing", opencode: "missing" });
    install(e);
    expect(tools(e)).toEqual({ claude: "installed", opencode: "installed" });
    writeFileSync(path(e), "// older");
    expect(tools(e)).toEqual({ claude: "installed", opencode: "outdated" });
    expect(state(e)).toBe("outdated");
  });

  it("reports opencode as not found where it never ran", () => {
    const e = env(null);
    install(e);
    expect(tools(e)).toEqual({ claude: "installed", opencode: null });
  });

  it.each([
    ["missing", "installed", "missing"],
    ["outdated", null, "outdated"],
    ["installed", null, "installed"],
    ["installed", "installed", "installed"],
    ["installed", "missing", "outdated"],
    ["installed", "outdated", "outdated"],
  ] as const)("Claude Code %s and opencode %s make the host %s", (claude, opencode, overall) => {
    expect(overallState({ claude, opencode })).toBe(overall);
  });
});
