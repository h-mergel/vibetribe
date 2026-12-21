import { describe, expect, it } from "vitest";
import { GITLAB_KEYCHAIN_SERVICE, KeychainTokenStore } from "../src/gitlab/keychain-store";

const ORIGIN = "https://gitlab.example.com:8443";
const TOKEN = "glpat-FAKE_token-1234";
const SECURITY = "/usr/bin/security";
const DELETE = ["delete-generic-password", "-s", GITLAB_KEYCHAIN_SERVICE];
const FIND = ["find-generic-password", "-s", GITLAB_KEYCHAIN_SERVICE, "-a", ORIGIN, "-w"];
const addLine = (origin: string, token: string): string =>
  `add-generic-password -s ${GITLAB_KEYCHAIN_SERVICE} -a "${origin}" -w "${token}"\n`;

type Call = { file: string; args: string[]; stdin?: string };

/**
 * A fake keychain behind `security`: items of the service by account. `delete` removes one item
 * (exit 44 when none is left), `-i` with an add line stores it, `find` prints it with a newline.
 */
function setup(
  o: {
    unlocked?: () => Promise<boolean>;
    items?: string[][];
    stored?: (token: string) => string;
    fail?: (call: Call) => string | undefined;
  } = {},
) {
  const calls: Call[] = [];
  const logs: string[] = [];
  const items: string[][] = o.items ?? [];
  let lockChecks = 0;
  const store = new KeychainTokenStore({
    isUnlocked: () => {
      lockChecks++;
      return o.unlocked ? o.unlocked() : Promise.resolve(true);
    },
    exec: async (file, args, stdin) => {
      const call: Call = stdin === undefined ? { file, args } : { file, args, stdin };
      calls.push(call);
      const code = o.fail?.(call);
      if (code !== undefined) throw new Error(code);
      if (args[0] === "delete-generic-password") {
        if (items.length === 0) throw new Error("44");
        items.shift();
        return "";
      }
      if (args[0] === "-i") {
        const m = /^add-generic-password -s \S+ -a "([^"]*)" -w "([^"]*)"\n$/.exec(stdin ?? "");
        if (m?.[1] !== undefined && m[2] !== undefined)
          items.push([m[1], o.stored ? o.stored(m[2]) : m[2]]);
        return "";
      }
      if (args[0] === "find-generic-password") {
        const item = items.find(([account]) => account === args[4]);
        if (!item) throw new Error("44");
        return `${item[1]}\n`;
      }
      throw new Error("1");
    },
    log: (l) => logs.push(l),
  });
  return { store, calls, logs, items, lockChecks: () => lockChecks };
}

describe("KeychainTokenStore", () => {
  it("save: removes every item of the service, adds one over stdin, reads it back", async () => {
    const t = setup({
      items: [
        ["https://old.example.com", "old"],
        [ORIGIN, "older"],
      ],
    });
    expect(await t.store.save(ORIGIN, TOKEN)).toBe("saved");
    expect(t.calls).toEqual([
      { file: SECURITY, args: DELETE },
      { file: SECURITY, args: DELETE },
      { file: SECURITY, args: DELETE },
      { file: SECURITY, args: ["-i"], stdin: addLine(ORIGIN, TOKEN) },
      { file: SECURITY, args: FIND },
    ]);
    expect(t.items).toEqual([[ORIGIN, TOKEN]]);
    // the token never travels in argv
    expect(t.calls.flatMap((c) => c.args).join(" ")).not.toContain(TOKEN);
  });

  it("save: a token with a dollar sign and a backtick reaches stdin unchanged", async () => {
    const token = "glpat-$HOME`id`";
    const t = setup();
    expect(await t.store.save(ORIGIN, token)).toBe("saved");
    expect(t.calls.find((c) => c.args[0] === "-i")?.stdin).toBe(addLine(ORIGIN, token));
    expect(await t.store.load(ORIGIN)).toBe(token);
  });

  it("load: the stored token without its trailing newline", async () => {
    const t = setup({ items: [[ORIGIN, TOKEN]] });
    expect(await t.store.load(ORIGIN)).toBe(TOKEN);
    expect(t.calls).toEqual([{ file: SECURITY, args: FIND }]);
  });

  it("a pure-hex token round-trips unchanged (no hex decoding)", async () => {
    const hex = "68656c6c6f";
    const t = setup();
    expect(await t.store.save(ORIGIN, hex)).toBe("saved");
    expect(await t.store.load(ORIGIN)).toBe(hex);
  });

  it.each([
    ["a double quote", 'glpat-a"b'],
    ["a single quote", "glpat-a'b"],
    ["a backslash", "glpat-a\\b"],
    ["a space", "glpat-a b"],
    ["a newline", "glpat-ab\n"],
    ["a non-ASCII character", "glpat-ä"],
    ["nothing", ""],
    ["513 characters", "a".repeat(513)],
  ])("save refuses a token with %s without running anything", async (_what, token) => {
    const t = setup();
    expect(await t.store.save(ORIGIN, token)).toBe("not_saved");
    expect(t.calls).toEqual([]);
    expect(t.lockChecks()).toBe(0);
  });

  it("save takes a token of 512 characters", async () => {
    const t = setup();
    expect(await t.store.save(ORIGIN, "a".repeat(512))).toBe("saved");
  });

  it.each([
    'https://a"b.com',
    "https://x.com/",
    "http://x.com",
    "https://user@x.com",
    "https://x.com/path",
    "https://x_y.com",
    "not a url",
  ])("refuses the origin %s without running anything", async (origin) => {
    const t = setup();
    expect(await t.store.save(origin, TOKEN)).toBe("not_saved");
    expect(await t.store.load(origin)).toBeNull();
    expect(t.calls).toEqual([]);
    expect(t.lockChecks()).toBe(0);
  });

  it.each([
    ["locked", () => Promise.resolve(false)],
    ["unknown", () => Promise.reject(new Error("timeout"))],
  ])("keychain %s: save not_saved, load and clear reject, nothing run", async (_s, unlocked) => {
    const t = setup({ unlocked, items: [[ORIGIN, TOKEN]] });
    expect(await t.store.save(ORIGIN, TOKEN)).toBe("not_saved");
    await expect(t.store.load(ORIGIN)).rejects.toThrow("keychain locked");
    await expect(t.store.clear()).rejects.toThrow("keychain locked");
    expect(t.calls).toEqual([]);
  });

  it("save: a read-back that differs removes the item again and is not_saved", async () => {
    const t = setup({ stored: (token) => `${token}x` });
    expect(await t.store.save(ORIGIN, TOKEN)).toBe("not_saved");
    const add = t.calls.findIndex((c) => c.args[0] === "-i");
    expect(t.calls.slice(add + 1)).toEqual([
      { file: SECURITY, args: FIND },
      { file: SECURITY, args: DELETE },
      { file: SECURITY, args: DELETE },
    ]);
    expect(t.items).toEqual([]);
  });

  it("save: a keychain that locks after the add is not read back or cleaned up", async () => {
    const answers = [true, false];
    const t = setup({ unlocked: () => Promise.resolve(answers.shift() ?? false) });
    expect(await t.store.save(ORIGIN, TOKEN)).toBe("not_saved");
    expect(t.calls.at(-1)?.args).toEqual(["-i"]);
    expect(t.logs).toEqual([
      "gitlab keychain: not saved (read back differs)",
      "gitlab keychain: not removed (locked)",
    ]);
  });

  it("save: a keychain that locks after a failing add is not cleaned up", async () => {
    const answers = [true, false];
    const t = setup({
      unlocked: () => Promise.resolve(answers.shift() ?? false),
      fail: (c) => (c.args[0] === "-i" ? "1" : undefined),
    });
    expect(await t.store.save(ORIGIN, TOKEN)).toBe("not_saved");
    expect(t.calls.at(-1)?.args).toEqual(["-i"]);
    expect(t.logs).toEqual([
      "gitlab keychain: not saved (1)",
      "gitlab keychain: not removed (locked)",
    ]);
  });

  it("save: a failing add is not_saved and removes whatever is left", async () => {
    const t = setup({ fail: (c) => (c.args[0] === "-i" ? "1" : undefined) });
    expect(await t.store.save(ORIGIN, TOKEN)).toBe("not_saved");
    expect(t.calls.at(-1)).toEqual({ file: SECURITY, args: DELETE });
  });

  it("save: an old item that cannot be removed is not_saved and adds nothing", async () => {
    const t = setup({ fail: (c) => (c.args[0] === "delete-generic-password" ? "1" : undefined) });
    expect(await t.store.save(ORIGIN, TOKEN)).toBe("not_saved");
    expect(t.calls.some((c) => c.args[0] === "-i")).toBe(false);
  });

  it("load: no item (exit 44) is null without a log line", async () => {
    const t = setup();
    expect(await t.store.load(ORIGIN)).toBeNull();
    expect(t.logs).toEqual([]);
  });

  it("load: another failure is null with its code only", async () => {
    const t = setup({ fail: () => "36" });
    expect(await t.store.load(ORIGIN)).toBeNull();
    expect(t.logs).toEqual(["gitlab keychain: not read (36)"]);
    const odd = setup({ fail: () => `bad ${TOKEN}` });
    expect(await odd.store.load(ORIGIN)).toBeNull();
    expect(odd.logs).toEqual(["gitlab keychain: not read (error)"]);
  });

  it("load: a stored value that is not a valid token is null", async () => {
    const t = setup({ items: [[ORIGIN, 'a"b']] });
    expect(await t.store.load(ORIGIN)).toBeNull();
  });

  it("clear: deletes until none is left", async () => {
    const t = setup({
      items: [
        [ORIGIN, TOKEN],
        [ORIGIN, TOKEN],
      ],
    });
    await t.store.clear();
    expect(t.calls).toEqual([
      { file: SECURITY, args: DELETE },
      { file: SECURITY, args: DELETE },
      { file: SECURITY, args: DELETE },
    ]);
    expect(t.items).toEqual([]);
  });

  it("clear: stops after 20 deletes and rejects, the item may still be there", async () => {
    const t = setup({ items: Array.from({ length: 30 }, () => [ORIGIN, TOKEN]) });
    await expect(t.store.clear()).rejects.toThrow("not removed");
    expect(t.calls).toHaveLength(20);
  });

  it("clear: rejects when a delete fails other than with no item", async () => {
    const t = setup({ items: [[ORIGIN, TOKEN]], fail: () => "timeout" });
    await expect(t.store.clear()).rejects.toThrow("not removed");
  });

  it("no log line contains the token or the origin", async () => {
    const all: string[] = [];
    const runs = [
      setup({ stored: (token) => `${token}x` }),
      setup({ fail: () => "1" }),
      setup({ unlocked: () => Promise.resolve(false) }),
      setup(),
    ];
    for (const t of runs) {
      await t.store.save(ORIGIN, TOKEN);
      await t.store.load(ORIGIN).catch(() => {});
      await t.store.clear().catch(() => {});
      all.push(...t.logs);
    }
    expect(all.length).toBeGreaterThan(0);
    for (const line of all) {
      expect(line).not.toContain(TOKEN);
      expect(line).not.toContain("gitlab.example.com");
    }
  });
});
