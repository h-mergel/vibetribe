import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readText, textFilePorts } from "../src/files";

let dirs: string[] = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), "vt-files-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

describe("textFilePorts", () => {
  it("reads null without a file, creates the folder and replaces the file atomically", async () => {
    const path = join(temp(), "vibetribe", "background.json");
    const ports = textFilePorts(path);
    expect(await ports.load()).toBeNull();
    await ports.save('{"v":1,"sessions":[]}');
    await ports.save('{"v":1,"sessions":[1]}');
    expect(await ports.load()).toBe('{"v":1,"sessions":[1]}');
    expect(readdirSync(join(path, ".."))).toEqual(["background.json"]);
  });

  it("writes through a temp file: a failed write leaves the old file untouched", async () => {
    const path = join(temp(), "background.json");
    const ports = textFilePorts(path);
    await ports.save("old");
    // a directory where the temp file goes makes the next write fail before the rename
    mkdirSync(`${path}.tmp`);
    await expect(ports.save("new")).rejects.toThrow();
    expect(await ports.load()).toBe("old");
  });

  it("an unreadable file is an error, not an empty list", async () => {
    const dir = temp();
    await expect(textFilePorts(dir).load()).rejects.toThrow();
  });
});

describe("readText", () => {
  it("reads a file's text and gives null when it cannot", () => {
    const dir = temp();
    const path = join(dir, "a.txt");
    writeFileSync(path, "text");
    expect(readText(path)).toBe("text");
    expect(readText(join(dir, "missing.txt"))).toBeNull();
    expect(readText(dir)).toBeNull();
  });
});
