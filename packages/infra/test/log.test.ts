import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createFileLog, dataDirOf } from "../src/log";

let dirs: string[] = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), "vt-log-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

describe("createFileLog", () => {
  it("creates the directory, appends timestamped lines and rotates at 1 MB keeping 5 files", () => {
    const dir = join(temp(), "logs");
    const log = createFileLog(dir, "plugin");
    log("hello");
    expect(readFileSync(join(dir, "plugin.log"), "utf8")).toMatch(/^\d{4}-\d\d-\d\dT.* hello\n$/);
    writeFileSync(join(dir, "plugin.log"), "x".repeat(1_000_001));
    for (let i = 0; i < 6; i++) {
      log(`round ${i}`);
      writeFileSync(join(dir, "plugin.log"), "x".repeat(1_000_001));
    }
    expect(readdirSync(dir).sort()).toEqual([
      "plugin.1.log",
      "plugin.2.log",
      "plugin.3.log",
      "plugin.4.log",
      "plugin.log",
    ]);
    expect(statSync(join(dir, "plugin.1.log")).size).toBe(1_000_001);
  });

  it("never throws when the directory cannot be created", () => {
    const file = join(temp(), "not-a-dir");
    writeFileSync(file, "");
    expect(() => createFileLog(join(file, "logs"), "hub")("x")).not.toThrow();
  });
});

describe("dataDirOf", () => {
  it("prefers APPDATA and falls back to the roaming path under home", () => {
    expect(dataDirOf({ APPDATA: "C:\\A" }, "C:\\H")).toBe(join("C:\\A", "vibetribe"));
    expect(dataDirOf({}, "C:\\H")).toBe(join("C:\\H", "AppData", "Roaming", "vibetribe"));
  });
});
