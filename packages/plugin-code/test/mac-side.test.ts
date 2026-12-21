import { join } from "node:path";
import type { DirPort } from "@vibetribe/hub";
import { type CheckResult, changed, ok, skipped } from "@vibetribe/infra";
import { describe, expect, it } from "vitest";
import {
  checkKeychainCredentials,
  checkMacPluginFolder,
  checkMacSessions,
  type MacDriftPorts,
  macDrift,
} from "../scripts/mac-side";

const H = join("/", "Users", "u");
const NOW = 1_760_000_000_000;
const HOUR = 3_600_000;
const TOKEN = "sk-ant-oat-secret";
const PS_START = "Sat Dec  6 09:15:02 2026";
const login = (fields: Record<string, unknown> = {}): string =>
  JSON.stringify({
    claudeAiOauth: { accessToken: TOKEN, refreshToken: "rt-secret", expiresAt: NOW + 2 * HOUR },
    ...fields,
  });
const sessionFile = (pid: number, procStart: unknown = PS_START) => ({
  name: `${pid}.json`,
  text: JSON.stringify({
    pid,
    sessionId: `s${pid}`,
    cwd: "/p",
    procStart,
    status: "idle",
    entrypoint: "cli",
  }),
});

/** Directories are entry lists, files are texts; the rest is missing. */
function fakeFs(entries: Record<string, string[] | string>): DirPort {
  return {
    list: async (dir) => {
      const e = entries[dir];
      if (Array.isArray(e)) return e;
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    },
    read: async (path) => {
      const e = entries[path];
      if (typeof e === "string") return e;
      throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    },
  };
}

describe("checkMacSessions", () => {
  const name = "session files (Mac)";

  it("asks ps only for live pids and compares procStart with its text", async () => {
    const asked: number[][] = [];
    const startTimes = async (pids: number[]) => {
      asked.push(pids);
      return new Map(pids.map((p) => [p, PS_START]));
    };
    const files = [sessionFile(11), sessionFile(12), sessionFile(13)];
    expect(await checkMacSessions(files, (pid) => pid !== 12, startTimes)).toEqual(
      ok(name, "2 live of 3 files"),
    );
    expect(asked).toEqual([[11, 13]]);
  });

  it("is skipped when no live process has a ps row", async () => {
    const files = [sessionFile(11)];
    expect(
      await checkMacSessions(
        files,
        () => true,
        async () => new Map(),
      ),
    ).toEqual(skipped(name, "no live session among 1 files"));
    expect(
      await checkMacSessions(
        files,
        () => false,
        async () => new Map(),
      ),
    ).toEqual(skipped(name, "no live session among 1 files"));
  });

  it("reports a running pid's file without procStart", async () => {
    const files = [sessionFile(11, null)];
    const startTimes = async (pids: number[]) => new Map(pids.map((p) => [p, PS_START]));
    expect(await checkMacSessions(files, () => true, startTimes)).toEqual(
      changed(name, "files of running pids without procStart: 1"),
    );
  });

  it("skips only this check, without error text, when ps fails", async () => {
    const failing = async (): Promise<Map<number, string>> => {
      throw Object.assign(new Error("ps: 4242 stderr"), { stderr: "pid 4242" });
    };
    expect(await checkMacSessions([sessionFile(4242)], () => true, failing)).toEqual(
      skipped(name, "process list unavailable"),
    );
  });
});

describe("checkKeychainCredentials", () => {
  const reader = (text: string | Error) => {
    const calls: string[] = [];
    const read = async () => {
      calls.push("read");
      if (text instanceof Error) throw text;
      return text;
    };
    return { calls, read };
  };

  it("reads the keychain only after the lock check says unlocked", async () => {
    const order: string[] = [];
    const r = await checkKeychainCredentials({
      isUnlocked: async () => {
        order.push("lock");
        return true;
      },
      read: async () => {
        order.push("read");
        return login();
      },
      now: NOW,
    });
    expect(order).toEqual(["lock", "read"]);
    expect(r.result).toEqual(ok("credentials", "expires in 2.0 h"));
    expect(r.credentials?.expiresAt).toBe(NOW + 2 * HOUR);
  });

  it("does not read while the keychain is locked or its state unknown", async () => {
    for (const isUnlocked of [async () => false, async () => Promise.reject(new Error("1"))]) {
      const { calls, read } = reader(login());
      const r = await checkKeychainCredentials({ isUnlocked, read, now: NOW });
      expect(r).toEqual({ result: skipped("credentials", "keychain locked"), credentials: null });
      expect(calls).toEqual([]);
    }
  });

  it("labels a missing item as the keychain's, not a file's", async () => {
    const { read } = reader(new Error("44"));
    expect(
      await checkKeychainCredentials({ isUnlocked: async () => true, read, now: NOW }),
    ).toEqual({ result: skipped("credentials", "no keychain item"), credentials: null });
  });

  it("reports an item whose field names changed, never a value", async () => {
    const { read } = reader(JSON.stringify({ oauth: { token: TOKEN } }));
    const r = await checkKeychainCredentials({ isUnlocked: async () => true, read, now: NOW });
    expect(r.result).toEqual(
      changed("credentials", "no claudeAiOauth with accessToken and expiresAt"),
    );
    expect(JSON.stringify(r.result)).not.toContain(TOKEN);
  });
});

describe("checkMacPluginFolder", () => {
  it("looks for the deployed manifest in Stream Deck's Mac plugin folder", () => {
    const asked: string[] = [];
    const exists = (path: string) => {
      asked.push(path);
      return true;
    };
    expect(checkMacPluginFolder(H, exists)).toEqual(ok("stream deck plugin", "installed"));
    expect(asked).toEqual([
      join(
        H,
        "Library",
        "Application Support",
        "com.elgato.StreamDeck",
        "Plugins",
        "dev.h2k.vibetribe.sdPlugin",
        "manifest.json",
      ),
    ]);
    expect(checkMacPluginFolder(H, () => false)).toEqual(
      changed("stream deck plugin", "no manifest.json in Plugins/dev.h2k.vibetribe.sdPlugin"),
    );
  });
});

describe("macDrift", () => {
  const claude = join(H, "Library", "Application Support", "Claude");
  const sessions = join(H, ".claude", "sessions");
  const portFile = join(H, ".vibetribe", "port");
  const usage = {
    five_hour: { utilization: 10, resets_at: "2026-12-06T12:00:00Z" },
    seven_day: { utilization: 20, resets_at: "2026-12-10T12:00:00Z" },
    extra_usage: { is_enabled: false },
  };

  const ports = (over: Partial<MacDriftPorts> = {}): MacDriftPorts => ({
    home: H,
    now: NOW,
    version: "2.1.0",
    fs: fakeFs({
      [join(claude, "claude_desktop_config.json")]: JSON.stringify({}),
      [sessions]: ["11.json", "notes.txt"],
      [join(sessions, "11.json")]: sessionFile(11).text,
    }),
    isAlive: () => true,
    startTimes: async (pids) => new Map(pids.map((p) => [p, PS_START])),
    isUnlocked: async () => true,
    readSecret: async () => login(),
    fetchImpl: (async (url: string) =>
      new Response(
        JSON.stringify(String(url).includes("usage") ? usage : { data: [] }),
      )) as typeof fetch,
    readText: (path) => (path === portFile ? "43710\n" : null),
    findHub: async (text) => (text === null ? null : 43710),
    exists: () => true,
    ...over,
  });
  const names = (results: CheckResult[]) => results.map((r) => r.name);

  it("runs the Mac lines in order, without WSL, Windows or port range lines", async () => {
    const results = await macDrift(ports());
    expect(names(results)).toEqual([
      "desktop folder",
      "desktop pins",
      "desktop session files",
      "session files (Mac)",
      "credentials",
      "remote session list",
      "usage",
      "port file",
      "stream deck plugin",
    ]);
    const by = (n: string) => results.find((r) => r.name === n);
    expect(by("desktop folder")).toEqual(
      ok("desktop folder", "Library/Application Support/Claude"),
    );
    expect(by("session files (Mac)")).toEqual(ok("session files (Mac)", "1 live of 1 files"));
    expect(by("credentials")?.outcome).toBe("ok");
    expect(by("port file")).toEqual(ok("port file", "43710"));
    expect(JSON.stringify(results)).not.toContain(TOKEN);
  });

  it("drift prints no gitlab line", async () => {
    const results = await macDrift(ports());
    expect(results.filter((r) => /gitlab/i.test(r.name))).toEqual([]);
  });

  it("requests nothing and reads no secret while the keychain is locked", async () => {
    const calls: string[] = [];
    const results = await macDrift(
      ports({
        isUnlocked: async () => false,
        readSecret: async () => {
          calls.push("read");
          return login();
        },
        fetchImpl: (async () => {
          calls.push("fetch");
          return new Response("{}");
        }) as typeof fetch,
      }),
    );
    expect(calls).toEqual([]);
    expect(results.filter((r) => r.outcome === "skipped").map((r) => r.name)).toEqual(
      expect.arrayContaining(["credentials", "remote session list", "usage"]),
    );
  });

  it("skips the port file when no hub answers", async () => {
    const results = await macDrift(ports({ findHub: async () => null }));
    expect(results.find((r) => r.name === "port file")).toEqual(
      skipped("port file", "no hub running"),
    );
  });
});
