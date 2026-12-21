import type { TextFilePorts } from "@vibetribe/infra";
import { describe, expect, it } from "vitest";
import type { GitlabClient } from "../src/gitlab/api";
import type { GitlabResult, PipelineInfo } from "../src/gitlab/types";
import { type GitlabRuntimeConfig, startPipelines } from "../src/runtime/loop";
import { PipelinesBoard } from "../src/runtime/state";

const T0 = Date.UTC(2026, 11, 18, 9);
const ok = <T>(value: T): GitlabResult<T> => ({ kind: "ok", value });
const failed: PipelineInfo = {
  id: 5,
  projectId: 1,
  ref: "main",
  status: "failed",
  source: "push",
  webUrl: "https://gl.example.com/h2k/app/-/pipelines/5",
  updatedAt: T0,
  finishedAt: T0,
  username: "h2k",
};

/** A fake GitLab client; `gate` holds back the first /user answer. */
function fakeClient(gate?: Promise<void>, username = "h2k") {
  const calls: string[] = [];
  const client: GitlabClient = {
    user: async () => {
      calls.push("user");
      if (gate && calls.filter((c) => c === "user").length === 1) await gate;
      return ok({ username, tokenExpiresAt: Date.UTC(2027, 0, 15) });
    },
    project: async () => {
      calls.push("project");
      return ok({ id: 1, name: "app", path: "h2k/app", defaultBranch: "main" });
    },
    pipelines: async (_id, q) => {
      calls.push("pipelines");
      return ok(q.username === undefined ? [failed] : []);
    },
    pipeline: async () => ok(failed),
    firstFailedJobUrl: async () => ok(null),
    branchExists: async () => ok(true),
    tagExists: async () => ok(false),
    mergeRequestOpen: async () => ok(true),
  };
  return { client, calls };
}

function gated() {
  let release!: () => void;
  const gate = new Promise<void>((res) => {
    release = res;
  });
  return { gate, release };
}

const memory = (saves: string[] = []): TextFilePorts => {
  let text: string | null = null;
  return {
    load: async () => text,
    save: async (t) => {
      saves.push(t);
      text = t;
    },
  };
};

const config = (saves: string[] = []): GitlabRuntimeConfig => ({
  origin: "https://gl.example.com",
  token: "test-token-not-real",
  projects: [1],
  storage: memory(saves),
});

/** A manual scheduler: nothing runs until `run` fires the due tasks. */
function fakeTime() {
  let at = T0;
  const tasks: { due: number; f: () => void; cancelled: boolean }[] = [];
  return {
    now: () => at,
    later: (ms: number, f: () => void) => {
      const t = { due: at + ms, f, cancelled: false };
      tasks.push(t);
      return {
        cancel: () => {
          t.cancelled = true;
        },
      };
    },
    pending: () => tasks.filter((t) => !t.cancelled),
    /** Advances the clock by `ms` and fires every task due by then. */
    run: async (ms = 0) => {
      await settle();
      at += ms;
      for (const t of tasks.splice(0)) {
        if (t.cancelled) continue;
        if (t.due <= at) t.f();
        else tasks.push(t);
      }
      await settle();
    },
  };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
};

function setup(clients: GitlabClient[]) {
  const time = fakeTime();
  const board = new PipelinesBoard();
  const log: string[] = [];
  const running = startPipelines({
    board,
    log: (l) => log.push(l),
    now: time.now,
    later: time.later,
    createClient: () => clients.shift() as GitlabClient,
  });
  return { time, board, running, log };
}

describe("PipelinesBoard", () => {
  it("holds the view and the record and tells listeners of every change", () => {
    const board = new PipelinesBoard();
    let heard = 0;
    const off = board.onChange(() => heard++);
    expect(board.state(T0)).toEqual({ view: null, record: { lastAt: null, error: null }, now: T0 });
    const view = { user: "h2k", tokenExpiresAt: null, units: [], projects: [] };
    board.gitlab(view);
    board.markError("timeout");
    board.markOk(T0);
    expect(board.state(T0 + 1)).toEqual({ view, record: { lastAt: T0, error: null }, now: T0 + 1 });
    board.markError("timeout");
    expect(board.state(T0).record).toEqual({ lastAt: T0, error: "timeout" });
    expect(heard).toBe(4);
    board.clear();
    expect(board.state(T0)).toEqual({ view: null, record: { lastAt: null, error: null }, now: T0 });
    expect(heard).toBe(5);
    off();
    board.clear();
    board.gitlab(view);
    expect(heard).toBe(5);
  });

  it("a throwing listener reaches onListenerError and does not stop the others", () => {
    const errors: unknown[] = [];
    const board = new PipelinesBoard({ onListenerError: (err) => errors.push(err) });
    let heard = 0;
    board.onChange(() => {
      throw new Error("boom");
    });
    board.onChange(() => heard++);
    board.markError("timeout");
    expect(heard).toBe(1);
    expect(errors).toHaveLength(1);
  });

  it("a clear with nothing to clear tells nobody", () => {
    const board = new PipelinesBoard();
    let heard = 0;
    board.onChange(() => heard++);
    board.clear();
    expect(heard).toBe(0);
  });
});

describe("startPipelines", () => {
  it("does nothing until set", async () => {
    const { client, calls } = fakeClient();
    const { time, board, running } = setup([client]);
    await time.run(0);
    expect(calls).toEqual([]);
    expect(running.api).toBeNull();
    expect(time.pending()).toEqual([]);
    expect(board.state(T0).view).toBeNull();
  });

  it("set starts a loop that publishes units and marks the source ok", async () => {
    const { client } = fakeClient();
    const { time, board, running } = setup([client]);
    running.set(config());
    await time.run(0);
    const s = board.state(time.now());
    expect(s.view?.user).toBe("h2k");
    expect(s.view?.units.map((u) => u.state)).toEqual(["failed"]);
    expect(s.record).toEqual({ lastAt: T0, error: null });
    expect(running.api).not.toBeNull();
    expect(time.pending()).toHaveLength(1);
  });

  it("the next pass starts only after the current one resolved", async () => {
    const { gate, release } = gated();
    const { client, calls } = fakeClient(gate);
    const { time, running } = setup([client]);
    running.set(config());
    await time.run(0);
    expect(calls).toEqual(["user"]);
    expect(time.pending()).toEqual([]);
    await time.run(3_600_000);
    expect(calls).toEqual(["user"]);
    release();
    await settle();
    expect(time.pending()).toHaveLength(1);
    const before = calls.length;
    await time.run(600_000);
    expect(calls.length).toBeGreaterThan(before);
  });

  it("set(null) leaves nothing scheduled and clears the view", async () => {
    const { client, calls } = fakeClient();
    const { time, board, running } = setup([client]);
    running.set(config());
    await time.run(0);
    expect(board.state(T0).view).not.toBeNull();
    running.set(null);
    expect(time.pending()).toEqual([]);
    expect(board.state(T0)).toEqual({ view: null, record: { lastAt: null, error: null }, now: T0 });
    expect(running.api).toBeNull();
    const after = calls.length;
    await time.run(3_600_000);
    expect(calls.length).toBe(after);
  });

  it("a pass that outlives remove-token publishes and saves nothing", async () => {
    const { gate, release } = gated();
    const old = fakeClient(gate);
    const saves: string[] = [];
    const { time, board, running } = setup([old.client]);
    let heard = 0;
    running.set(config(saves));
    await time.run(0);
    board.onChange(() => heard++);
    running.set(null);
    heard = 0;
    release();
    await settle();
    expect(old.calls).toEqual(["user"]);
    expect(saves).toEqual([]);
    expect(heard).toBe(0);
    expect(board.state(T0).view).toBeNull();
    expect(time.pending()).toEqual([]);
  });

  it("a replaced setup's pass neither calls its client nor saves over its successor", async () => {
    const { gate, release } = gated();
    const old = fakeClient(gate, "old-user");
    const next = fakeClient(undefined, "new-user");
    const oldSaves: string[] = [];
    const { time, board, running } = setup([old.client, next.client]);
    running.set(config(oldSaves));
    await time.run(0);
    running.set(config());
    await time.run(0);
    release();
    await settle();
    expect(old.calls).toEqual(["user"]);
    expect(oldSaves).toEqual([]);
    expect(board.state(T0).view?.user).toBe("new-user");
    expect(time.pending()).toHaveLength(1);
  });

  it("an invalid address marks the source invalid address", async () => {
    const { client } = fakeClient();
    const time = fakeTime();
    const board = new PipelinesBoard();
    const log: string[] = [];
    let bad = false;
    const running = startPipelines({
      board,
      log: (l) => log.push(l),
      now: time.now,
      later: time.later,
      createClient: () => {
        if (bad) throw new Error("GitLab origin must be https");
        return client;
      },
    });
    running.set(config());
    await time.run(0);
    expect(board.state(T0).view).not.toBeNull();
    bad = true;
    running.set({ ...config(), origin: "http://gl.example.com" });
    const s = board.state(T0);
    expect(s.view).toBeNull();
    expect(s.record.error).toBe("invalid address");
    expect(running.api).toBeNull();
    expect(time.pending()).toEqual([]);
    expect(log).toContain("gitlab: invalid address");
  });

  it("stop() ends the loop", async () => {
    const { gate, release } = gated();
    const { client, calls } = fakeClient(gate);
    const { time, running } = setup([client]);
    running.set(config());
    await time.run(0);
    running.stop();
    release();
    await settle();
    expect(time.pending()).toEqual([]);
    expect(running.api).toBeNull();
    running.set(config());
    await time.run(3_600_000);
    expect(calls).toEqual(["user"]);
  });

  it("a listener that throws on every change never stops polling", async () => {
    const { client, calls } = fakeClient();
    const { time, board, running, log } = setup([client]);
    board.onChange(() => {
      throw new Error("listener failed");
    });
    running.set(config());
    await time.run(0);
    expect(time.pending()).toHaveLength(1);
    expect(log.some((l) => l.startsWith("gitlab poll failed"))).toBe(false);
    expect(board.state(T0).record).toEqual({ lastAt: T0, error: null });
    const before = calls.length;
    await time.run(600_000);
    expect(calls.length).toBeGreaterThan(before);
    expect(time.pending()).toHaveLength(1);
  });

  it("a pass that throws logs the error's name only", async () => {
    const { client } = fakeClient();
    const broken = { ...client, user: async () => ok(null as never) };
    const { time, running, log } = setup([broken]);
    running.set(config());
    await time.run(0);
    expect(log).toContain("gitlab poll failed: TypeError");
    expect(log.join("\n")).not.toContain("username");
  });

  it("presses reach the poller", async () => {
    const { client } = fakeClient();
    const { time, board, running } = setup([client]);
    running.set(config());
    await time.run(0);
    const id = board.state(T0).view?.units[0]?.id as string;
    await running.api?.seen(id);
    expect(board.state(T0).view?.units[0]?.seen).toBe(true);
    await expect(running.api?.targetUrl(id)).resolves.toBe(failed.webUrl);
    await expect(running.api?.refreshUnit(id)).resolves.toBeUndefined();
  });
});
