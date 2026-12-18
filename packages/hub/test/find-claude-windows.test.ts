import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findClaudeWindows } from "../src/usage/find-claude-windows";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "vt-find-claude-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const home = () => join(root, "home");
const desktop = () => join(root, "desktop");
const put = (path: string): string => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, "");
  return path;
};
const bundled = (version: string, build = "abc") =>
  join(desktop(), "claude-code", version, build, "claude.exe");
const find = (onPath: string | null = null, desktopDirs = [desktop()]) =>
  findClaudeWindows({ home: home(), desktopDirs, onPath: () => onPath });

describe("findClaudeWindows", () => {
  it("takes the PATH first, then the native installer's folder, then Claude Desktop's copy", () => {
    const inDesktop = put(bundled("2.1.347"));
    expect(find()).toBe(inDesktop);
    const installed = put(join(home(), ".local", "bin", "claude.exe"));
    expect(find()).toBe(installed);
    expect(find("C:\\bin\\claude.exe")).toBe("C:\\bin\\claude.exe");
  });

  it("takes Claude Desktop's newest version by number, not by text", () => {
    put(bundled("2.1.99"));
    const newest = put(bundled("2.1.100"));
    put(bundled("2.0.300"));
    expect(find()).toBe(newest);
  });

  it("skips a newer version folder without claude.exe and names that are no version", () => {
    mkdirSync(dirname(bundled("2.1.348")), { recursive: true });
    put(bundled("tmp"));
    put(bundled("9.9.9-partial"));
    const usable = put(bundled("2.1.347"));
    expect(find()).toBe(usable);
  });

  it("does not take a folder named claude.exe", () => {
    mkdirSync(bundled("2.1.347"), { recursive: true });
    mkdirSync(join(home(), ".local", "bin", "claude.exe"), { recursive: true });
    expect(find()).toBeNull();
  });

  it("looks through Claude Desktop's possible folders in order", () => {
    const here = put(bundled("2.1.347"));
    expect(find(null, [join(root, "missing"), desktop()])).toBe(here);
  });

  it("is null when there is none anywhere", () => {
    expect(find()).toBeNull();
  });
});
