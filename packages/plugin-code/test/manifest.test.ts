import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dataDirFor, platformOf } from "@vibetribe/infra";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ACTION_UUIDS, PLUGIN_UUID } from "../src/ids";
import { PREFER_PINNED_KEY } from "../src/settings";
import { SETUP_REQUESTS } from "../src/setup/controller";
import { freePort } from "./helpers";

const pkg = fileURLToPath(new URL("..", import.meta.url));
const dir = join(pkg, `${PLUGIN_UUID}.sdPlugin`);
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as {
  Name: string;
  UUID: string;
  SDKVersion: number;
  CodePath: string;
  Icon: string;
  CategoryIcon: string;
  Nodejs: { Version: string };
  Version: string;
  Author: string;
  URL: string;
  SupportURL: string;
  PropertyInspectorPath: string;
  Software: { MinimumVersion: string };
  OS: { Platform: string; MinimumVersion: string }[];
  Profiles: { Name: string }[];
  Actions: {
    UUID: string;
    Icon: string;
    Controllers: string[];
    SupportedInMultiActions: boolean;
    States: { Image: string }[];
    UserTitleEnabled: boolean;
    PropertyInspectorPath?: string;
  }[];
};

describe("manifest", () => {
  it("the manifest has no pipeline actions and one profile", () => {
    expect(manifest.Actions.filter((a) => /pipeline/i.test(a.UUID))).toEqual([]);
    expect(manifest.Profiles.map((p) => p.Name)).toEqual(["profiles/VibeTribe"]);
  });

  it("names the plugin and exactly the actions the code registers", () => {
    expect(manifest.UUID).toBe(PLUGIN_UUID);
    expect(manifest.SDKVersion).toBe(3);
    expect(manifest.Nodejs.Version).toBe("24");
    expect(manifest.CodePath).toBe("bin/plugin.js");
    expect(new Set(manifest.Actions.map((a) => a.UUID))).toEqual(
      new Set(Object.values(ACTION_UUIDS)),
    );
    expect(manifest.Actions).toHaveLength(Object.keys(ACTION_UUIDS).length);
    expect(new Set(manifest.Actions.map((a) => a.UUID)).size).toBe(manifest.Actions.length);
    expect(manifest.Name).toBe("VibeTribe Code");
    expect(manifest.Version).toBe("2.0.0.0");
    expect(manifest.Author).toBe("h2k.dev");
    expect(manifest.URL).toBe("https://github.com/h-mergel/vibetribe");
    expect(manifest.SupportURL).toBe("https://github.com/h-mergel/vibetribe/issues");
    expect(manifest.Software.MinimumVersion).toBe("7.1");
    expect(manifest.OS).toEqual([
      { Platform: "mac", MinimumVersion: "13" },
      { Platform: "windows", MinimumVersion: "10" },
    ]);
    for (const a of manifest.Actions) {
      expect(a.Controllers).toEqual(["Keypad"]);
      expect(a.SupportedInMultiActions).toBe(false);
      expect(a.UserTitleEnabled).toBe(false);
      expect(existsSync(join(dir, `${a.Icon}.svg`))).toBe(true);
      for (const s of a.States) expect(existsSync(join(dir, `${s.Image}.svg`))).toBe(true);
    }
    expect(existsSync(join(dir, `${manifest.CategoryIcon}.svg`))).toBe(true);
    expect(existsSync(join(dir, `${manifest.Icon}.svg`))).toBe(true);
  });
});

describe("property inspector", () => {
  const html = readFileSync(join(dir, manifest.PropertyInspectorPath), "utf8");

  it("every action shares one local page; only the session slot shows the preference for pinned sessions", () => {
    expect(manifest.Actions.every((a) => a.PropertyInspectorPath === undefined)).toBe(true);
    expect(html).toContain(
      "window.connectElgatoStreamDeckSocket = (port, uuid, registerEvent, _info, actionInfo) =>",
    );
    expect(html).toContain(`const SLOT = "${ACTION_UUIDS.slot}";`);
    expect(html).toContain('$("pinned").hidden = action !== SLOT;');
    expect(html).toContain(`const HOME = "${ACTION_UUIDS.home}";`);
    expect(html).toContain('$("home").hidden = action !== HOME;');
    expect(html).toContain(`const KEY = "${PREFER_PINNED_KEY}";`);
    // unticked only when saved as false: the same default as the plugin
    expect(html).toContain("box.checked = settings[KEY] !== false;");
    expect(html).toContain('event: "setGlobalSettings"');
  });

  it("asks the plugin only for the setup steps it knows and shows what it answers", () => {
    const asked = [...html.matchAll(/ask\("([a-z-]+)"\)/g)].map((m) => m[1]);
    expect(new Set(asked)).toEqual(new Set(SETUP_REQUESTS));
    expect(html).not.toMatch(/donat|sponsor|copyright|©|>Save</i);
  });

  it("works offline: nothing loads from elsewhere; the only links are the socket and the setup help", () => {
    expect(html).not.toMatch(/\b(src|href)\s*=/);
    // the example address is only a hint in its field, never loaded
    const placeholder = 'placeholder="http://localhost:4096"';
    expect(html).toContain(placeholder);
    const links = html.replace(placeholder, "").match(/\w+:\/\/[\w./#-]+/g) ?? [];
    expect(links).toEqual([
      "https://github.com/h-mergel/vibetribe#install-from-the-marketplace",
      "ws://127.0.0.1",
    ]);
  });
});

describe("DRM", () => {
  /** every source file below `dir` (absolute paths) */
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? sources(join(dir, e.name)) : [join(dir, e.name)],
    );
  const packages = join(pkg, "..");
  /** source folders that esbuild bundles into plugin.js, with the files that never ship */
  const bundled: { dir: string; skip: string[] }[] = [
    // headless mode never ships in the package
    { dir: "plugin-code/src", skip: ["headless.ts"] },
    { dir: "deck/src", skip: ["profile.ts"] },
    { dir: "infra/src", skip: [] },
    // the PNG, raster and profile entries serve scripts and tests only
    { dir: "render/src", skip: ["png.ts", "raster.ts"] },
    // the standalone hub process has its own entry
    { dir: "hub/src", skip: ["main.ts"] },
    { dir: "core/src", skip: [] },
    { dir: "protocol/src", skip: [] },
    { dir: "reporter/src/setup", skip: [] },
  ];

  it.each(bundled)(
    "$dir reads no manifest and nothing next to itself, so the plugin's files may stay encrypted",
    ({ dir, skip }) => {
      const root = join(packages, dir);
      const shipped = sources(root).filter((f) => !skip.includes(f.slice(root.length + 1)));
      expect(shipped.length).toBeGreaterThan(0);
      for (const file of shipped) {
        const code = readFileSync(file, "utf8");
        expect(code, file).not.toMatch(/manifest\.json|import\.meta|__dirname|process\.cwd\(\)/);
      }
    },
  );
});

describe("bundle", () => {
  beforeAll(
    () =>
      new Promise<void>((resolve, reject) => {
        const b = spawn(process.execPath, ["build.mjs"], { cwd: pkg });
        let stderr = "";
        b.stderr.setEncoding("utf8").on("data", (c: string) => {
          stderr += c;
        });
        b.on("close", (code) => (code === 0 ? resolve() : reject(new Error(stderr))));
      }),
    60_000,
  );

  it("is one ESM file with the SDK inside, without resvg, plus the PNG icons at 256 and 512", () => {
    const js = readFileSync(join(dir, "bin", "plugin.js"), "utf8");
    expect(js).toContain(`"${PLUGIN_UUID}"`);
    expect(js).toContain('"setImage"');
    // ws (CommonJS inside the SDK) must find a working require for node built-ins
    expect(js.startsWith('import { createRequire as __createRequire } from "node:module";')).toBe(
      true,
    );
    expect(js).not.toContain("resvg");
    expect(js).not.toMatch(/from\s+["']@vibetribe/);
    // the reporter rides along as text, written out on setup
    expect(js).toContain("usage: reporter.mjs hook | statusline | setup");
    // DRM: the only manifest read is the SDK's own (it answers null for an encrypted manifest),
    // and nothing writes next to the bundle
    const sdkReader = [
      'join(process.cwd(), "manifest.json")',
      "Failed to read manifest.json as the file does not exist.",
    ];
    expect(sdkReader.reduce((rest, text) => rest.replace(text, ""), js)).not.toContain(
      "manifest.json",
    );
    expect(js).not.toMatch(
      /(writeFile|appendFile|mkdir|copyFile|rename)\w*\([^)]*(__dirname|import\.meta)/,
    );
    expect(JSON.parse(readFileSync(join(dir, "bin", "package.json"), "utf8"))).toEqual({
      type: "module",
    });
    for (const [name, width] of [
      [`${manifest.Icon}.png`, 256],
      [`${manifest.Icon}@2x.png`, 512],
    ] as const) {
      const png = readFileSync(join(dir, name));
      expect(png.subarray(0, 8)).toEqual(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      );
      // IHDR width at byte 16
      expect(png.readUInt32BE(16)).toBe(width);
    }
  });
});

const until = async (check: () => boolean, ms: number, what: string): Promise<void> => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};

describe("bundle at runtime", () => {
  const children: ChildProcess[] = [];
  const scratch: string[] = [];
  afterEach(() => {
    for (const c of children.splice(0)) c.kill();
    for (const d of scratch.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  /**
   * Runs bin/plugin.js of `pluginDir` with scratch profile dirs, a free hub port and no Stream Deck.
   * VIBETRIBE_NO_ACCOUNT keeps it away from the real keychain and from `claude`.
   */
  async function run(pluginDir: string, extraEnv: Record<string, string> = {}) {
    const root = mkdtempSync(join(tmpdir(), "vibetribe-smoke-"));
    scratch.push(root);
    const hubPort = await freePort();
    const sdPort = await freePort(); // nothing listens there: the SDK connect is refused
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      APPDATA: root,
      LOCALAPPDATA: root,
      HOME: root,
      USERPROFILE: root,
      VIBETRIBE_PORT: String(hubPort),
      VIBETRIBE_WSL_DISTRO: "none",
      VIBETRIBE_NO_ACCOUNT: "1",
      ...extraEnv,
    };
    const logPath = join(
      dataDirFor(platformOf(process.platform, env).platform, env, root),
      "logs",
      "plugin.log",
    );
    const child = spawn(
      process.execPath,
      [
        join(pluginDir, "bin", "plugin.js"),
        "-port",
        String(sdPort),
        "-pluginUUID",
        "x",
        "-registerEvent",
        "registerPlugin",
        "-info",
        JSON.stringify({
          application: {
            platform: "windows",
            version: "7.6.0",
            language: "de",
            platformVersion: "10",
          },
          plugin: { uuid: PLUGIN_UUID, version: "0.1.0.0" },
          devicePixelRatio: 2,
          colors: {},
          devices: [],
        }),
      ],
      { env },
    );
    children.push(child);
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (c: string) => {
      stderr += c;
    });
    const exit = new Promise<number | null>((r) => child.on("close", (code) => r(code)));
    const logText = (): string => {
      try {
        return readFileSync(logPath, "utf8");
      } catch {
        return "";
      }
    };
    return { child, exit, hubPort, stderr: () => stderr, logText };
  }

  // on Linux the default platform; on a Mac both, each with its own data folder
  const platformEnvs: Record<string, string>[] =
    process.platform === "darwin"
      ? [{ VIBETRIBE_PLATFORM: "mac" }, { VIBETRIBE_PLATFORM: "windows" }]
      : [{}];

  it.each(platformEnvs.map((e) => [e.VIBETRIBE_PLATFORM ?? "default", e] as const))(
    "starts (%s platform): the hub listens, nothing complains about a dynamic require, no keychain",
    async (_name, extraEnv) => {
      const p = await run(dir, extraEnv);
      await until(() => p.logText().includes("hub listening"), 10_000, "hub listening");
      p.child.kill();
      expect(p.stderr()).not.toContain("Dynamic require");
      expect(p.logText()).not.toContain("Dynamic require");
      expect(p.logText()).not.toMatch(/^\S+ keychain:/m);
    },
    20_000,
  );

  it("exits non-zero and frees the hub port when the SDK connection fails during startup", async () => {
    const p = await run(dir);
    const code = await Promise.race([
      p.exit,
      new Promise<string>((r) => setTimeout(() => r("still running"), 10_000)),
    ]);
    expect(code).toBe(1);
    expect(p.logText()).toContain("startup failed");
    await new Promise<void>((resolve, reject) => {
      const s = createServer();
      s.on("error", reject);
      s.listen(p.hubPort, "127.0.0.1", () => s.close(() => resolve()));
    });
  }, 20_000);
});
