import { describe, expect, it } from "vitest";
import {
  decodeSecret,
  KEYCHAIN_BACKOFF_MS,
  KEYCHAIN_CACHE_MS,
  KEYCHAIN_SERVICE,
  KeychainCredentials,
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
