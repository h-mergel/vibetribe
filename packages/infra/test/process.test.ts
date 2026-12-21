import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import {
  type ExecQuietFile,
  execQuiet,
  isProcessAlive,
  KEYCHAIN_STATUS_SCRIPT,
  keychainStatus,
} from "../src/process";

const SECRET = '{"claudeAiOauth":{"accessToken":"sk-ant-oat01-FAKE-SECRET","expiresAt":9}}';

const errno = (code: string) => Object.assign(new Error(code), { code });

describe("isProcessAlive (injected kill)", () => {
  it("EPERM means alive, ESRCH means gone, success means alive", () => {
    expect(
      isProcessAlive(1, () => {
        throw errno("EPERM");
      }),
    ).toBe(true);
    expect(
      isProcessAlive(1, () => {
        throw errno("ESRCH");
      }),
    ).toBe(false);
    expect(isProcessAlive(1, () => true)).toBe(true);
  });
});

describe("execQuiet (the default exec of the keychain readers)", () => {
  it("runs the file without a shell, utf8, a 5 s timeout and stdin closed", async () => {
    const seen: unknown[] = [];
    let ended = false;
    const run: ExecQuietFile = (file, args, options, callback) => {
      seen.push({ file, args, options });
      queueMicrotask(() => callback(null, "out\n", ""));
      return {
        stdin: {
          on: () => {},
          end: () => {
            ended = true;
          },
        },
      };
    };
    expect(await execQuiet(run)("/usr/bin/security", ["x"])).toBe("out\n");
    expect(seen).toEqual([
      {
        file: "/usr/bin/security",
        args: ["x"],
        options: { encoding: "utf8", timeout: 5_000, shell: false, windowsHide: true },
      },
    ]);
    expect(ended).toBe(true);
  });

  it("ignores an error on stdin (a tool that exits before stdin closes)", async () => {
    const stdin = new EventEmitter() as EventEmitter & { end(): void };
    stdin.end = () => stdin.emit("error", new Error("EPIPE"));
    const run: ExecQuietFile = (_f, _a, _o, callback) => {
      queueMicrotask(() => callback(null, "out", ""));
      return { stdin };
    };
    expect(await execQuiet(run)("/x", [])).toBe("out");
  });

  it("rejects with only the exit code, or timeout when it was killed", async () => {
    const failing =
      (err: object): ExecQuietFile =>
      (_f, _a, _o, callback) => {
        callback(Object.assign(new Error(`Command failed ${SECRET}`), err), SECRET, SECRET);
        return { stdin: null };
      };
    const exit = await execQuiet(failing({ code: 44 }))("/x", []).catch((e: Error) => e);
    expect(exit).toEqual(new Error("44"));
    const killed = execQuiet(failing({ code: null, killed: true, signal: "SIGTERM" }));
    await expect(killed("/x", [])).rejects.toThrow(/^timeout$/);
  });

  it("writes the given stdin and then closes it, keeping it off the arguments", async () => {
    const seen: { args: string[]; written: (string | undefined)[] } = { args: [], written: [] };
    const run: ExecQuietFile = (_f, args, _o, callback) => {
      seen.args = args;
      queueMicrotask(() => callback(null, "", ""));
      return { stdin: { on: () => {}, end: (data?: string) => seen.written.push(data) } };
    };
    await execQuiet(run)("/usr/bin/security", ["-i"], "add-generic-password x\n");
    expect(seen).toEqual({ args: ["-i"], written: ["add-generic-password x\n"] });
  });
});

describe("keychainStatus", () => {
  it("asks osascript's JavaScript with the status script", async () => {
    const seen: unknown[] = [];
    const status = keychainStatus(async (file, args) => {
      seen.push([file, args]);
      return "unlocked\n";
    });
    expect(await status()).toBe(true);
    expect(seen).toEqual([
      ["/usr/bin/osascript", ["-l", "JavaScript", "-e", KEYCHAIN_STATUS_SCRIPT]],
    ]);
  });

  it("is false for locked", async () => {
    expect(await keychainStatus(async () => "locked\n")()).toBe(false);
  });

  it("reads the default keychain's status bit without asking for a password", () => {
    expect(KEYCHAIN_STATUS_SCRIPT).toContain("SecKeychainCopyDefault");
    expect(KEYCHAIN_STATUS_SCRIPT).toContain("SecKeychainGetStatus");
    expect(KEYCHAIN_STATUS_SCRIPT).toContain("& 1");
    expect(KEYCHAIN_STATUS_SCRIPT).not.toMatch(/find-generic-password|Unlock/);
  });

  it("rejects when osascript fails", async () => {
    const status = keychainStatus(async () => {
      throw new Error("1");
    });
    await expect(status()).rejects.toThrow();
  });
});
