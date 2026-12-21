import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("../scripts/pack.sh", import.meta.url));
const CODE = "dev.h2k.vibetribe";
const CI = "dev.h2k.vibetribe-ci";
const hasBash = spawnSync("bash", ["-c", "true"]).status === 0;

/** A scratch repo root with both plugin folders and a `streamdeck` shim that logs and writes the package. */
let root = "";

const write = (path: string, text: string): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const read = (path: string): string => readFileSync(path, "utf8");

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "vt-pack-"));
  write(join(root, "packages", "plugin-code", `${CODE}.sdPlugin`, "manifest.json"), "code");
  write(join(root, "packages", "plugin-ci", `${CI}.sdPlugin`, "manifest.json"), "ci");
  write(
    join(root, "shims", "streamdeck"),
    `#!/bin/sh
echo "$@" >> "${root}/streamdeck.log"
[ "$1" = pack ] || exit 0
name=$(basename "$5" .sdPlugin)
cat "$5/manifest.json" > "$4/$name.streamDeckPlugin"
`,
  );
  chmodSync(join(root, "shims", "streamdeck"), 0o755);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const pack = (...args: string[]) => {
  const res = spawnSync("bash", [script, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { PATH: `${join(root, "shims")}:${process.env.PATH}` },
  });
  return { code: res.status, out: res.stdout + res.stderr };
};

describe.skipIf(!hasBash)("pack.sh", () => {
  it("validates and packs a staged copy into dist/<uuid>", () => {
    const { code } = pack("packages/plugin-ci", CI);
    expect(code).toBe(0);
    expect(read(join(root, "dist", CI, `${CI}.streamDeckPlugin`))).toBe("ci");
    const staged = `dist/stage/${CI}/${CI}.sdPlugin`;
    expect(read(join(root, "streamdeck.log"))).toBe(
      `validate ${staged}\npack --force --output dist/${CI} ${staged}\n`,
    );
  });

  it("packing one plugin keeps the other's output", () => {
    write(join(root, "dist", CODE, `${CODE}.streamDeckPlugin`), "code package");
    write(join(root, "dist", CODE, "marketplace", "icon.png"), "code media");
    write(join(root, "dist", "stage", CODE, `${CODE}.sdPlugin`, "manifest.json"), "code stage");
    expect(pack("packages/plugin-ci", CI).code).toBe(0);
    expect(read(join(root, "dist", CODE, `${CODE}.streamDeckPlugin`))).toBe("code package");
    expect(read(join(root, "dist", CODE, "marketplace", "icon.png"))).toBe("code media");
    expect(existsSync(join(root, "dist", "stage", CODE, `${CODE}.sdPlugin`))).toBe(true);
    expect(read(join(root, "dist", CI, `${CI}.streamDeckPlugin`))).toBe("ci");
  });

  it("packing a plugin again replaces its own earlier output", () => {
    write(join(root, "dist", CI, "stale.txt"), "old");
    expect(pack("packages/plugin-ci", CI).code).toBe(0);
    expect(existsSync(join(root, "dist", CI, "stale.txt"))).toBe(false);
  });

  it.each([
    ["no arguments", []],
    ["a UUID with a path", ["packages/plugin-code", "../x"]],
  ])("refuses %s", (_name, args) => {
    const { code, out } = pack(...(args as string[]));
    expect(code).toBe(1);
    expect(out).toContain("usage: pack.sh <plugin-dir> <uuid>");
    expect(existsSync(join(root, "dist"))).toBe(false);
  });
});
