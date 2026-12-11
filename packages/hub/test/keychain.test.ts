import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import {
  decodeSecret,
  type ExecQuietFile,
  execQuiet,
  KEYCHAIN_BACKOFF_MS,
  KEYCHAIN_CACHE_MS,
  KEYCHAIN_SERVICE,
  KEYCHAIN_STATUS_SCRIPT,
  KeychainCredentials,
  keychainStatus,
  securityReader,
} from "../src/usage/keychain";

const SECRET = '{"claudeAiOauth":{"accessToken":"sk-ant-oat01-FAKE-SECRET","expiresAt":9}}';

function setup(o: { unlocked?: () => Promise<boolean>; read?: () => Promise<string> } = {}) {
  let t = 1_000_000;
  const calls = { read: 0, status: 0 };
  const logs: string[] = [];
  const creds = new KeychainCredentials({
    read: () => {
      calls.read++;
      return o.read ? o.read() : Promise.resolve(SECRET);
    },
    isUnlocked: () => {
      calls.status++;
      return o.unlocked ? o.unlocked() : Promise.resolve(true);
    },
    now: () => t,
    log: (line) => logs.push(line),
  });
  return {
    creds,
    calls,
    logs,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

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

describe("securityReader", () => {
  it("reads Claude Code's item of the account and decodes it", async () => {
    const seen: unknown[] = [];
    const read = securityReader("heinz", async (file, args) => {
      seen.push([file, args]);
      return `${SECRET}\n`;
    });
    expect(await read()).toBe(SECRET);
    expect(seen).toEqual([
      ["/usr/bin/security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", "heinz", "-w"]],
    ]);
    expect(KEYCHAIN_SERVICE).toBe("Claude Code-credentials");
  });
});

describe("decodeSecret", () => {
  it("trims the line end of JSON", () => {
    expect(decodeSecret('{"a":1}\n')).toBe('{"a":1}');
  });

  it("decodes hex as UTF-8", () => {
    const hex = Buffer.from('{"a":"ü"}', "utf8").toString("hex");
    expect(decodeSecret(`${hex}\n`)).toBe('{"a":"ü"}');
  });

  it("keeps anything else as trimmed text", () => {
    expect(decodeSecret("zz\n")).toBe("zz");
    expect(decodeSecret("abc")).toBe("abc");
  });

  it("keeps JSON that happens to be hex digits", () => {
    expect(decodeSecret("12\n")).toBe("12");
  });
});

describe("KeychainCredentials", () => {
  it("never reads while the keychain is locked and checks again only after 60 s", async () => {
    const k = setup({ unlocked: async () => false });
    expect(await k.creds.text()).toBeNull();
    expect(k.calls).toEqual({ read: 0, status: 1 });
    k.advance(KEYCHAIN_CACHE_MS - 1);
    expect(await k.creds.text()).toBeNull();
    expect(k.calls.status).toBe(1);
    k.advance(1);
    expect(await k.creds.text()).toBeNull();
    expect(k.calls).toEqual({ read: 0, status: 2 });
    expect(k.logs).toEqual(["keychain: locked"]);
  });

  it("treats a failing status check as locked", async () => {
    const k = setup({
      unlocked: async () => {
        throw new Error("timeout");
      },
    });
    expect(await k.creds.text()).toBeNull();
    expect(k.calls.read).toBe(0);
    expect(k.logs).toEqual(["keychain: status unknown"]);
  });

  it("logs the lock state once per change", async () => {
    const states = [false, false, true, false];
    const k = setup({ unlocked: async () => states.shift() ?? true });
    for (let i = 0; i < 4; i++) {
      await k.creds.text();
      k.advance(KEYCHAIN_CACHE_MS);
    }
    expect(k.logs).toEqual(["keychain: locked", "keychain: locked"]);
    expect(k.calls.read).toBe(1);
  });

  it("caches the text for 60 s", async () => {
    const k = setup();
    expect(await k.creds.text()).toBe(SECRET);
    k.advance(KEYCHAIN_CACHE_MS - 1);
    expect(await k.creds.text()).toBe(SECRET);
    expect(k.calls).toEqual({ read: 1, status: 1 });
    k.advance(1);
    expect(await k.creds.text()).toBe(SECRET);
    expect(k.calls).toEqual({ read: 2, status: 2 });
  });

  it("shares one read between overlapping calls", async () => {
    const k = setup();
    const [a, b] = await Promise.all([k.creds.text(), k.creds.text()]);
    expect(a).toBe(SECRET);
    expect(b).toBe(SECRET);
    expect(k.calls).toEqual({ read: 1, status: 1 });
  });

  it("backs off for 5 min after a failed read", async () => {
    let fail = true;
    const k = setup({
      read: async () => {
        if (fail) throw new Error("44");
        return SECRET;
      },
    });
    expect(await k.creds.text()).toBeNull();
    expect(k.logs).toEqual(["keychain: not read (44)"]);
    fail = false;
    k.advance(4 * 60_000);
    expect(await k.creds.text()).toBeNull();
    expect(k.calls.read).toBe(1);
    k.advance(KEYCHAIN_BACKOFF_MS - 4 * 60_000);
    expect(await k.creds.text()).toBe(SECRET);
    expect(k.calls.read).toBe(2);
    expect(k.logs).toEqual(["keychain: not read (44)"]);
  });

  it("invalidate forces a new read, but not during the backoff", async () => {
    let fail = false;
    const k = setup({
      read: async () => {
        if (fail) throw new Error("timeout");
        return SECRET;
      },
    });
    await k.creds.text();
    k.creds.invalidate();
    expect(await k.creds.text()).toBe(SECRET);
    expect(k.calls.read).toBe(2);
    fail = true;
    k.creds.invalidate();
    expect(await k.creds.text()).toBeNull();
    k.creds.invalidate();
    expect(await k.creds.text()).toBeNull();
    expect(k.calls.read).toBe(3);
    expect(k.logs).toEqual(["keychain: not read (timeout)"]);
  });

  it("invalidate does not skip the wait after a locked keychain", async () => {
    const k = setup({ unlocked: async () => false });
    await k.creds.text();
    k.creds.invalidate();
    await k.creds.text();
    expect(k.calls.status).toBe(1);
  });

  it("unlocked checks the lock without reading and shares the 60 s wait with text", async () => {
    let open = false;
    const k = setup({ unlocked: async () => open });
    expect(await k.creds.unlocked()).toBe(false);
    open = true;
    expect(await k.creds.text()).toBeNull();
    expect(await k.creds.unlocked()).toBe(false);
    expect(k.calls).toEqual({ read: 0, status: 1 });
    expect(k.logs).toEqual(["keychain: locked"]);
    k.advance(KEYCHAIN_CACHE_MS);
    expect(await k.creds.unlocked()).toBe(true);
    expect(k.calls).toEqual({ read: 0, status: 2 });
  });

  it("unlocked is false when the status check fails", async () => {
    const k = setup({
      unlocked: async () => {
        throw new Error("timeout");
      },
    });
    expect(await k.creds.unlocked()).toBe(false);
    expect(k.logs).toEqual(["keychain: status unknown"]);
  });

  it("never logs the secret, even from a read error that carries it", async () => {
    const k = setup({
      read: async () => {
        throw new Error(SECRET);
      },
    });
    await k.creds.text();
    expect(k.logs).toEqual(["keychain: not read (error)"]);
    for (const line of k.logs) expect(line).not.toContain("FAKE-SECRET");
  });
});
