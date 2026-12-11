import { hostId } from "@vibetribe/protocol";
import { describe, expect, it } from "vitest";
import { MacSessionSource, type MacSourcePorts } from "../src/sessions/mac-source";
import { macStartTimes } from "../src/sessions/ports";
import type { DirPort } from "../src/sessions/sources";

const errno = (code: string) => Object.assign(new Error(code), { code });

const dir = "/u/.claude/sessions";
const START = "Sun Dec  6 18:48:07 2026";

const sessionJson = (pid: number, sid: string, procStart: string) =>
  JSON.stringify({
    pid,
    sessionId: sid,
    cwd: "/p",
    procStart,
    status: "idle",
    entrypoint: "cli",
    name: sid,
  });

function fakeFs(files: Record<string, string>): DirPort & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    list: async (d) =>
      Object.keys(files)
        .filter((p) => p.startsWith(`${d}/`))
        .map((p) => p.slice(d.length + 1)),
    read: async (path) => {
      reads.push(path);
      const v = files[path];
      if (v === undefined) throw errno("ENOENT");
      return v;
    },
  };
}

function ports(
  files: Record<string, string>,
  startTimes: MacSourcePorts["startTimes"],
): MacSourcePorts & { fs: ReturnType<typeof fakeFs>; calls: number[][]; logs: string[] } {
  const calls: number[][] = [];
  const logs: string[] = [];
  return {
    dir,
    fs: fakeFs(files),
    isAlive: () => true,
    startTimes: (pids) => {
      calls.push(pids);
      return startTimes(pids);
    },
    log: (line) => logs.push(line),
    calls,
    logs,
  };
}

const ids = (snap: Awaited<ReturnType<MacSessionSource["scan"]>>) =>
  "sessions" in snap ? snap.sessions.map((s) => s.sessionId) : snap;

describe("MacSessionSource", () => {
  it("lists a live session whose start time matches the file exactly", async () => {
    const p = ports(
      { [`${dir}/12.json`]: sessionJson(12, "a", START) },
      async () => new Map([[12, START]]),
    );
    const src = new MacSessionSource(p);
    const snap = await src.scan(5);
    expect(src.name).toBe("sessions:mac");
    expect(snap).toMatchObject({ host: hostId("mac", null, "x"), hostKind: "mac", at: 5 });
    expect(ids(snap)).toEqual(["a"]);
    expect(p.fs.reads).toEqual(["/u/.claude/sessions/12.json"]);
  });

  it("skips dead pids and sessions whose start time differs", async () => {
    const p = ports(
      {
        [`${dir}/12.json`]: sessionJson(12, "recycled", START),
        [`${dir}/13.json`]: sessionJson(13, "dead", START),
      },
      async () => new Map([[12, "Sun Dec  6 18:48:08 2026"]]),
    );
    p.isAlive = (pid) => pid !== 13;
    const src = new MacSessionSource(p);
    expect(ids(await src.scan(1))).toEqual([]);
    expect(p.calls).toEqual([[12]]);
    // pid reuse: the start time is queried again
    await src.scan(2);
    expect(p.calls).toEqual([[12], [12]]);
  });

  it("does not query a pid missing from ps again within 60 s", async () => {
    const p = ports({ [`${dir}/12.json`]: sessionJson(12, "a", START) }, async () => new Map());
    const src = new MacSessionSource(p);
    expect(ids(await src.scan(0))).toEqual([]);
    expect(ids(await src.scan(59_999))).toEqual([]);
    expect(p.calls).toEqual([[12]]);
    await src.scan(60_000);
    expect(p.calls).toEqual([[12], [12]]);
  });

  it("negative-caches a pid when ps finds none of the pids, without a log line", async () => {
    const p = ports({ [`${dir}/12.json`]: sessionJson(12, "a", START) }, (pids) =>
      macStartTimes(pids, async () => {
        throw Object.assign(new Error("exit 1"), { code: 1, stdout: "", stderr: "" });
      }),
    );
    const src = new MacSessionSource(p);
    expect(ids(await src.scan(0))).toEqual([]);
    await src.scan(1);
    expect(p.calls).toEqual([[12]]);
    expect(p.logs).toEqual([]);
  });

  it("survives a failing ps: no sessions, queried again next scan, logged once", async () => {
    let fail = true;
    const p = ports({ [`${dir}/12.json`]: sessionJson(12, "a", START) }, async () => {
      if (fail) throw errno("ETIMEDOUT");
      return new Map([[12, START]]);
    });
    const src = new MacSessionSource(p);
    expect(ids(await src.scan(0))).toEqual([]);
    expect(ids(await src.scan(1))).toEqual([]);
    expect(p.calls).toEqual([[12], [12]]);
    expect(p.logs).toEqual(["ps failed: ETIMEDOUT"]);
    fail = false;
    expect(ids(await src.scan(2))).toEqual(["a"]);
    expect(p.logs).toEqual(["ps failed: ETIMEDOUT"]);
  });

  it("logs a failing ps again after it worked in between", async () => {
    let fail = true;
    const p = ports(
      {
        [`${dir}/12.json`]: sessionJson(12, "a", START),
        [`${dir}/14.json`]: sessionJson(14, "b", START),
      },
      async () => {
        if (fail) throw errno("ENOENT");
        return new Map([[12, START]]);
      },
    );
    const src = new MacSessionSource(p);
    await src.scan(0);
    fail = false;
    await src.scan(1);
    fail = true;
    await src.scan(60_001);
    expect(p.logs).toEqual(["ps failed: ENOENT", "ps failed: ENOENT"]);
  });

  it("carries a vanished file while the start time still matches", async () => {
    const files: Record<string, string> = { [`${dir}/12.json`]: sessionJson(12, "a", START) };
    const p = ports(files, async () => new Map([[12, START]]));
    const list = p.fs.list;
    p.fs.list = async (d) => [...new Set([...(await list(d)), "12.json"])];
    const src = new MacSessionSource(p);
    expect(ids(await src.scan(0))).toEqual(["a"]);
    delete files[`${dir}/12.json`];
    expect(ids(await src.scan(1))).toEqual(["a"]);
  });

  it("is an empty snapshot when the sessions folder does not exist", async () => {
    const p = ports({}, async () => new Map());
    p.fs.list = async () => {
      throw errno("ENOENT");
    };
    const snap = await new MacSessionSource(p).scan(3);
    expect(snap).toEqual({ host: "mac", hostKind: "mac", at: 3, sessions: [] });
    expect(p.calls).toEqual([]);
  });
});
