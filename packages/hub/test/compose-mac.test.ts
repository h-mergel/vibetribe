import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type MacHubOptions, macDesktopDirs, macHubConfig } from "../src/compose-mac";
import { findClaudeMac } from "../src/usage/cli";

// A uid without a passwd entry: userInfo() throws. Only a real keychain read may ask for it.
vi.mock("node:os", async (original) => ({
  ...(await original<typeof import("node:os")>()),
  userInfo: () => {
    throw new Error("no passwd entry");
  },
}));

let dirs: string[] = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), "vt-compose-mac-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs = [];
});

const login = (accessToken: string, expiresAt: number) =>
  JSON.stringify({ claudeAiOauth: { accessToken, refreshToken: "r", expiresAt } });

/** Every seam faked: no keychain, no ps, no claude. */
const options = (home: string, over: Partial<MacHubOptions> = {}): MacHubOptions => ({
  log: () => {},
  token: "abc",
  home,
  env: {},
  account: "tester",
  readSecret: async () => login("k", 2_000),
  isUnlocked: async () => true,
  startTimes: async () => new Map(),
  findClaude: () => null,
  runVersion: async () => "2.0.0 (Claude Code)",
  ...over,
});

describe("macHubConfig", () => {
  it("wires this Mac's sessions and the remote list, with the port file in ~/.vibetribe", async () => {
    const home = temp();
    const { config, summary, signIn } = await macHubConfig(
      options(home, { findClaude: () => "/opt/homebrew/bin/claude" }),
    );
    expect(config.sources.map((s) => s.name)).toEqual(["sessions:mac"]);
    expect(summary).toBe("sources sessions:mac, sessions:remote, claude /opt/homebrew/bin/claude");
    expect(signIn).toBeTypeOf("function");
    expect(config.token).toBe("abc");
    await config.savePort?.(37710);
    expect(readFileSync(join(home, ".vibetribe", "port"), "utf8")).toBe("37710");
  });

  it("has no sign-in without a claude or with VIBETRIBE_NO_ACCOUNT", async () => {
    const off = await macHubConfig(
      options(temp(), { env: { VIBETRIBE_NO_ACCOUNT: "1" }, findClaude: () => "/c/claude" }),
    );
    expect(off.signIn).toBeNull();
    expect((await macHubConfig(options(temp()))).signIn).toBeNull();
  });

  it("keeps background jobs and the usage cache in Application Support", async () => {
    const home = temp();
    const { config } = await macHubConfig(options(home));
    await config.background?.save("x");
    const dir = join(home, "Library", "Application Support", "vibetribe");
    expect(readFileSync(join(dir, "background.json"), "utf8")).toBe("x");
    await config.remoteSeen?.save("y");
    expect(readFileSync(join(dir, "remote-seen.json"), "utf8")).toBe("y");
  });

  it("reads the login from the keychain and the credentials file, the later one wins", async () => {
    const home = temp();
    const { config } = await macHubConfig(options(home));
    expect(await config.usage?.ports.readCredentials()).toEqual({
      accessToken: "k",
      expiresAt: 2_000,
    });
    mkdirSync(join(home, ".claude"));
    writeFileSync(join(home, ".claude", ".credentials.json"), login("f", 3_000));
    expect((await config.remote?.ports.readCredentials())?.accessToken).toBe("f");
  });

  it("with a locked keychain only the credentials file counts", async () => {
    const home = temp();
    let read = 0;
    const { config } = await macHubConfig(
      options(home, {
        isUnlocked: async () => false,
        readSecret: async () => {
          read++;
          return login("k", 2_000);
        },
      }),
    );
    expect(await config.usage?.ports.readCredentials()).toBeNull();
    mkdirSync(join(home, ".claude"));
    writeFileSync(join(home, ".claude", ".credentials.json"), login("f", 1_000));
    expect((await config.usage?.ports.readCredentials())?.accessToken).toBe("f");
    expect(read).toBe(0);
  });

  it("with VIBETRIBE_NO_ACCOUNT=1 neither reads the keychain nor looks for claude", async () => {
    const home = temp();
    let read = 0;
    let looked = 0;
    const { config, summary } = await macHubConfig(
      options(home, {
        env: { VIBETRIBE_NO_ACCOUNT: "1" },
        readSecret: async () => {
          read++;
          return login("k", 2_000);
        },
        findClaude: () => {
          looked++;
          return "/usr/local/bin/claude";
        },
      }),
    );
    expect(await config.usage?.ports.readCredentials()).toBeNull();
    expect(await config.remote?.ports.readCredentials()).toBeNull();
    expect(await config.usage?.refresher.request(Date.now())).toBe(false);
    expect([read, looked]).toEqual([0, 0]);
    expect(summary).toMatch(/claude off \(VIBETRIBE_NO_ACCOUNT\)$/);
  });

  it("with VIBETRIBE_NO_ACCOUNT=1 never asks for the macOS user", async () => {
    const {
      readSecret: _,
      account: __,
      ...rest
    } = options(temp(), {
      env: { VIBETRIBE_NO_ACCOUNT: "1" },
    });
    const { config } = await macHubConfig(rest);
    expect(await config.usage?.ports.readCredentials()).toBeNull();
  });

  it("never starts claude while the keychain is locked, even with a file token near expiry", async () => {
    const home = temp();
    mkdirSync(join(home, ".claude"));
    writeFileSync(join(home, ".claude", ".credentials.json"), login("f", Date.now() + 60_000));
    let runs = 0;
    const { config } = await macHubConfig(
      options(home, {
        isUnlocked: async () => false,
        findClaude: () => "/Users/x/.local/bin/claude",
        runner: () => async () => {
          runs++;
          return true;
        },
      }),
    );
    expect(await config.usage?.refresher.request(Date.now())).toBe(false);
    expect(runs).toBe(0);
  });

  it("re-reads the keychain right after a refresh, so the refresher sees the new expiry", async () => {
    const home = temp();
    let secret = login("old", Date.now() + 60_000);
    const runs: string[][] = [];
    const lines: string[] = [];
    const { config } = await macHubConfig(
      options(home, {
        log: (l) => lines.push(l),
        readSecret: async () => secret,
        findClaude: () => "/Users/x/.local/bin/claude",
        runner: (exe) => async (args) => {
          runs.push([exe, ...args]);
          secret = login("new", Date.now() + 3_600_000);
          return true;
        },
      }),
    );
    expect(await config.usage?.refresher.request(Date.now())).toBe(true);
    expect(runs[0]?.[0]).toBe("/Users/x/.local/bin/claude");
    expect(lines).toContain("token refresh: ok");
    expect((await config.usage?.ports.readCredentials())?.accessToken).toBe("new");
  });

  it("without claude there is nothing to refresh with", async () => {
    const { config } = await macHubConfig(options(temp()));
    expect(await config.usage?.refresher.request(Date.now())).toBe(false);
  });

  it("looks for Claude Desktop in Application Support", () => {
    expect(macDesktopDirs("/Users/x")).toEqual(["/Users/x/Library/Application Support/Claude"]);
  });
});

describe("findClaudeMac", () => {
  const candidates = [
    "/Users/x/.local/bin/claude",
    "/Users/x/.claude/local/claude",
    "/opt/homebrew/bin/claude",
    "/usr/local/bin/claude",
  ];

  it("takes the first executable in the installer's, the local, Homebrew's and /usr/local order", () => {
    const asked: string[] = [];
    expect(
      findClaudeMac("/Users/x", (p) => {
        asked.push(p);
        return false;
      }),
    ).toBeNull();
    expect(asked).toEqual(candidates);
    for (const [i, path] of candidates.entries()) {
      const found = new Set(candidates.slice(i));
      expect(findClaudeMac("/Users/x", (p) => found.has(p))).toBe(path);
    }
  });

  it("by default needs the execute bit", () => {
    const home = temp();
    const local = join(home, ".local", "bin");
    const own = join(home, ".claude", "local");
    mkdirSync(local, { recursive: true });
    mkdirSync(own, { recursive: true });
    writeFileSync(join(local, "claude"), "", { mode: 0o644 });
    writeFileSync(join(own, "claude"), "", { mode: 0o755 });
    expect(findClaudeMac(home)).toBe(join(own, "claude"));
    chmodSync(join(local, "claude"), 0o755);
    expect(findClaudeMac(home)).toBe(join(local, "claude"));
  });
});
