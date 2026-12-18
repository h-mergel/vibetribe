import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { findClaudeExe } from "./cli";

const EXE = "claude.exe";
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

const namesIn = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

/** Version folders, newest first; other names are dropped. */
function versionsIn(dir: string): string[] {
  return namesIn(dir)
    .flatMap((name) => {
      const parts = VERSION.exec(name)?.slice(1).map(Number);
      return parts ? [{ name, parts }] : [];
    })
    .sort((a, b) => {
      const at = a.parts.findIndex((n, i) => n !== b.parts[i]);
      return at < 0 ? 0 : (b.parts[at] ?? 0) - (a.parts[at] ?? 0);
    })
    .map((v) => v.name);
}

/** Claude Desktop's own copy: claude-code\<version>\<build>\claude.exe in its folder. */
function bundledIn(desktopDir: string): string | null {
  const root = join(desktopDir, "claude-code");
  for (const version of versionsIn(root)) {
    const dir = join(root, version);
    const exe = namesIn(dir)
      .map((build) => join(dir, build, EXE))
      .find(isFile);
    if (exe) return exe;
  }
  return null;
}

export interface ClaudeWindowsPlaces {
  home: string;
  /** Claude Desktop's possible folders, in order. */
  desktopDirs: readonly string[];
  /** Seam: the PATH lookup; defaults to `where.exe claude` (synchronous, at most 5 s). */
  onPath?: () => string | null;
}

/**
 * claude.exe on Windows: on the PATH, else where the native installer puts it, else the copy that
 * comes with Claude Desktop. Desktop's path changes with its updates and the plugin keeps the PATH
 * it was started with, so look again before each use instead of keeping the result.
 */
export function findClaudeWindows(p: ClaudeWindowsPlaces): string | null {
  const onPath = (p.onPath ?? findClaudeExe)();
  if (onPath) return onPath;
  const installed = join(p.home, ".local", "bin", EXE);
  if (isFile(installed)) return installed;
  for (const dir of p.desktopDirs) {
    const exe = bundledIn(dir);
    if (exe) return exe;
  }
  return null;
}
