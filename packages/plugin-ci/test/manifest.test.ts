import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dataDirFor, platformOf } from "@vibetribe/infra";
import { beforeAll, describe, expect, it } from "vitest";
import { writeBundledProfiles } from "../scripts/bundled-profile";
import { ACTION_UUIDS, PLUGIN_UUID } from "../src/ids";
import { PROFILES } from "../src/layouts";

const pkg = fileURLToPath(new URL("..", import.meta.url));
const dir = join(pkg, `${PLUGIN_UUID}.sdPlugin`);
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as {
  UUID: string;
  Name: string;
  Category: string;
  Version: string;
  PropertyInspectorPath?: string;
  CodePath: string;
  Icon: string;
  CategoryIcon: string;
  Profiles: { Name: string; DeviceType: number }[];
  Actions: { UUID: string; Icon: string; States: { Image: string }[] }[];
};
const codeManifest = JSON.parse(
  readFileSync(
    join(pkg, "..", "plugin-code", "dev.h2k.vibetribe.sdPlugin", "manifest.json"),
    "utf8",
  ),
) as Record<string, unknown>;

describe("manifest", () => {
  it("manifest UUIDs match the ids", () => {
    expect(manifest.UUID).toBe(PLUGIN_UUID);
    expect(manifest.Name).toBe("VibeTribe CI");
    expect(manifest.Category).toBe("VibeTribe");
    expect(manifest.Version).toBe("1.0.0.0");
    expect(manifest.Actions.map((a) => a.UUID).sort()).toEqual(Object.values(ACTION_UUIDS).sort());
  });

  it("the plugin UUID is not inside Code's namespace", () => {
    expect(PLUGIN_UUID.startsWith(`${codeManifest.UUID}.`)).toBe(false);
    expect(PLUGIN_UUID).not.toBe(codeManifest.UUID);
    for (const uuid of Object.values(ACTION_UUIDS))
      expect(uuid.startsWith(`${PLUGIN_UUID}.`)).toBe(true);
  });

  it("shares the store fields with Code's manifest", () => {
    for (const key of ["URL", "SupportURL", "OS", "Nodejs", "SDKVersion", "Software"])
      expect(manifest[key as keyof typeof manifest]).toEqual(codeManifest[key]);
  });

  it("the property inspector page exists", () => {
    expect(manifest.PropertyInspectorPath).toBe("ui/vibetribe-ci.html");
    expect(existsSync(join(dir, manifest.PropertyInspectorPath as string))).toBe(true);
  });

  it("manifest Profiles match the layouts", () => {
    expect(manifest.Profiles.map((p) => [p.Name, p.DeviceType])).toEqual(
      PROFILES.map((p) => [p.entry, p.deviceType]),
    );
  });

  it("every manifest image path exists", () => {
    for (const a of manifest.Actions) {
      expect(existsSync(join(dir, `${a.Icon}.svg`))).toBe(true);
      for (const s of a.States) expect(existsSync(join(dir, `${s.Image}.svg`))).toBe(true);
    }
    expect(existsSync(join(dir, `${manifest.CategoryIcon}.svg`))).toBe(true);
    expect(existsSync(join(dir, `${manifest.Icon}.svg`))).toBe(true);
  });
});

describe("DRM", () => {
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? sources(join(dir, e.name)) : [join(dir, e.name)],
    );
  const packages = join(pkg, "..");
  /** source folders that esbuild bundles into plugin.js, with the files that never ship */
  const bundled: { dir: string; skip: string[] }[] = [
    { dir: "plugin-ci/src", skip: [] },
    { dir: "deck/src", skip: ["profile.ts"] },
    { dir: "infra/src", skip: [] },
    { dir: "pipelines/src", skip: [] },
    // the PNG, raster and profile entries serve scripts and tests only
    { dir: "render/src", skip: ["png.ts", "raster.ts"] },
  ];

  it.each(bundled)("$dir: the bundle never reads its own folder", ({ dir, skip }) => {
    const root = join(packages, dir);
    const shipped = sources(root).filter((f) => !skip.includes(f.slice(root.length + 1)));
    expect(shipped.length).toBeGreaterThan(0);
    for (const file of shipped) {
      const code = readFileSync(file, "utf8");
      expect(code, file).not.toMatch(/manifest\.json|import\.meta|__dirname|process\.cwd\(\)/);
    }
  });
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
        b.on("close", (code) => {
          if (code !== 0) return reject(new Error(stderr));
          writeBundledProfiles(dir);
          resolve();
        });
      }),
    60_000,
  );
  const js = (): string => readFileSync(join(dir, "bin", "plugin.js"), "utf8");

  it("is one ESM file with the SDK inside and a require for ws", () => {
    expect(js()).toContain(`"${PLUGIN_UUID}"`);
    expect(js()).toContain('"setImage"');
    expect(js().startsWith('import { createRequire as __createRequire } from "node:module";')).toBe(
      true,
    );
    expect(js()).not.toContain("resvg");
    expect(js()).not.toMatch(/from\s+["']@vibetribe/);
    expect(JSON.parse(readFileSync(join(dir, "bin", "package.json"), "utf8"))).toEqual({
      type: "module",
    });
  });

  it("the bundle never reads its own folder", () => {
    // the only manifest read is the SDK's own, which answers null for an encrypted manifest
    const sdkReader = [
      'join(process.cwd(), "manifest.json")',
      "Failed to read manifest.json as the file does not exist.",
    ];
    expect(sdkReader.reduce((rest, text) => rest.replace(text, ""), js())).not.toContain(
      "manifest.json",
    );
    expect(js()).not.toMatch(
      /(writeFile|appendFile|mkdir|copyFile|rename)\w*\([^)]*(__dirname|import\.meta)/,
    );
  });

  it("the bundle carries no reporter", () => {
    expect(js()).not.toContain("reporter.mjs");
    expect(js()).not.toContain("__REPORTER_SOURCE__");
    expect(js()).not.toContain("usage: reporter.mjs");
  });

  it("every manifest path exists", () => {
    expect(existsSync(join(dir, manifest.CodePath))).toBe(true);
    for (const [name, width] of [
      [`${manifest.Icon}.png`, 256],
      [`${manifest.Icon}@2x.png`, 512],
    ] as const) {
      const png = readFileSync(join(dir, name));
      // IHDR width at byte 16
      expect(png.readUInt32BE(16)).toBe(width);
    }
    for (const p of manifest.Profiles)
      expect(existsSync(join(dir, `${p.Name}.streamDeckProfile`)), p.Name).toBe(true);
  });

  it("exits non-zero without a Stream Deck to connect to, without a dynamic require", async () => {
    const root = mkdtempSync(join(tmpdir(), "vibetribe-ci-smoke-"));
    try {
      const probe = createServer();
      await new Promise<void>((r) => probe.listen(0, "127.0.0.1", r));
      const { port } = probe.address() as { port: number };
      await new Promise<void>((r) => probe.close(() => r()));
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        APPDATA: root,
        LOCALAPPDATA: root,
        HOME: root,
        USERPROFILE: root,
      };
      delete env.VIBETRIBE_PLATFORM;
      const child = spawn(
        process.execPath,
        [
          join(dir, manifest.CodePath),
          "-port",
          String(port),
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
            plugin: { uuid: PLUGIN_UUID, version: "1.0.0.0" },
            devicePixelRatio: 2,
            colors: {},
            devices: [],
          }),
        ],
        { env },
      );
      let stderr = "";
      child.stderr.setEncoding("utf8").on("data", (c: string) => {
        stderr += c;
      });
      const code = await new Promise<number | null>((r) => child.on("close", r));
      const log = readFileSync(
        join(dataDirFor(platformOf(process.platform, env).platform, env, root), "logs", "ci.log"),
        "utf8",
      );
      expect(code).toBe(1);
      expect(log).toContain("startup failed");
      expect(stderr + log).not.toContain("Dynamic require");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 20_000);
});
