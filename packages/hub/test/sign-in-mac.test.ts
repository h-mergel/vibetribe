import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signInScript, startSignInMac, writeExecutableSync } from "../src/usage/sign-in-mac";

let dirs: string[] = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), "vt-sign-in-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

const fakeChild = () => {
  const handlers: Record<string, (err: Error) => void> = {};
  return {
    handlers,
    child: {
      once: (event: string, fn: (err: Error) => void) => {
        handlers[event] = fn;
      },
      unref: vi.fn(),
    },
  };
};

describe("signInScript", () => {
  it("clears the API credentials and execs claude auth login", () => {
    expect(signInScript("/Users/x/.local/bin/claude")).toBe(
      "#!/bin/sh\nunset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN CLAUDE_CODE_OAUTH_TOKEN\nexec '/Users/x/.local/bin/claude' auth login\n",
    );
  });

  it("escapes a single quote in the path", () => {
    expect(signInScript("/Users/o'x/claude")).toContain("exec '/Users/o'\\''x/claude' auth login");
  });
});

describe("writeExecutableSync", () => {
  it("leaves mode 0o700 over an existing 0o644 file", () => {
    const path = join(temp(), "f.command");
    writeFileSync(path, "old");
    chmodSync(path, 0o644);
    writeExecutableSync(path, "new");
    expect(readFileSync(path, "utf8")).toBe("new");
    expect(statSync(path).mode & 0o777).toBe(0o700);
  });

  // a file size limit makes the OS accept only the first part of a write, as a full disk does
  it.skipIf(process.platform === "win32")(
    "throws and keeps the original when only part can be written",
    async () => {
      const dir = temp();
      const path = join(dir, "f.command");
      writeFileSync(path, "original");
      const script = join(dir, "write.mjs");
      await build({
        stdin: {
          contents: `import { writeExecutableSync } from "./sign-in-mac";
            writeExecutableSync(process.argv[2], "x".repeat(1_000_000));`,
          resolveDir: join(import.meta.dirname, "../src/usage"),
        },
        bundle: true,
        platform: "node",
        format: "esm",
        outfile: script,
      });
      const limited = 'ulimit -f 8 && exec "$0" "$@"';
      const run = spawnSync("sh", ["-c", limited, process.execPath, script, path], {
        encoding: "utf8",
      });
      expect(readFileSync(path, "utf8")).toBe("original");
      expect(run.stderr).toContain("EFBIG");
      expect(run.status).toBe(1);
    },
  );
});

describe("startSignInMac", () => {
  it("writes the script, then opens it in Terminal", () => {
    const home = temp();
    const { child } = fakeChild();
    const spawn = vi.fn(() => child);
    expect(startSignInMac("/c/claude", home, () => {}, { spawn })).toBe(true);
    const file = join(home, ".vibetribe", "sign-in.command");
    expect(readFileSync(file, "utf8")).toBe(signInScript("/c/claude"));
    expect(statSync(file).mode & 0o777).toBe(0o700);
    expect(spawn).toHaveBeenCalledWith("/usr/bin/open", ["-a", "Terminal", file], {
      detached: true,
      stdio: "ignore",
      shell: false,
    });
    expect(child.unref).toHaveBeenCalled();
  });

  it("returns false with one log line and no spawn when writing fails", () => {
    const lines: string[] = [];
    const spawn = vi.fn();
    const write = () => {
      throw new Error("disk full");
    };
    expect(startSignInMac("/c/claude", temp(), (l) => lines.push(l), { write, spawn })).toBe(false);
    expect(lines).toHaveLength(1);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("logs a spawn error without throwing", () => {
    const lines: string[] = [];
    const { child, handlers } = fakeChild();
    expect(startSignInMac("/c/claude", temp(), (l) => lines.push(l), { spawn: () => child })).toBe(
      true,
    );
    handlers.error?.(new Error("boom"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("boom");
  });
});
