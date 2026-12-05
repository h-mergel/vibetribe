import { afterEach, describe, expect, it, vi } from "vitest";
import type { GitlabClient } from "../src/gitlab/api";
import { GITLAB_SLOW_MS } from "../src/gitlab/poller";
import type { GitlabResult, PipelineInfo } from "../src/gitlab/types";
import { renderDebugHtml } from "../src/http/debug";
import { Hub } from "../src/hub";
import { type GitlabRuntimeConfig, type RunningHub, startHub } from "../src/runtime";

let running: RunningHub | null = null;
afterEach(async () => {
  vi.useRealTimers();
  await running?.stop();
  running = null;
});

const ok = <T>(value: T): GitlabResult<T> => ({ kind: "ok", value });
const failed: PipelineInfo = {
  id: 5,
  projectId: 1,
  ref: "main",
  status: "failed",
  source: "push",
  webUrl: "https://gl.example.com/h2k/app/-/pipelines/5",
  updatedAt: 1_000,
  finishedAt: 1_000,
  username: "h2k",
};

/** A fake GitLab client; `gate` holds back the first /user answer. */
function fakeClient(gate?: Promise<void>, username = "h2k") {
  const calls: string[] = [];
  const polls: string[] = [];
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
      polls.push("pipelines");
      return ok(q.username === undefined ? [failed] : []);
    },
    pipeline: async () => ok(failed),
    firstFailedJobUrl: async () => ok(null),
    branchExists: async () => ok(true),
    tagExists: async () => ok(false),
    mergeRequestOpen: async () => ok(true),
  };
  return { client, calls, polls };
}

const memory = (saves: string[] = []): GitlabRuntimeConfig["storage"] => {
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

const startWith = async (client: GitlabClient, extra: { log?: (l: string) => void } = {}) => {
  running = await startHub({
    port: 0,
    token: "t",
    sources: [],
    usage: null,
    createClient: () => client,
    ...extra,
  });
  return running;
};

describe("GitLab in the hub", () => {
  it("off by default: state.gitlab is null and no gitlab source exists", async () => {
    const { client, calls } = fakeClient();
    const r = await startWith(client);
    const s = r.hub.state(Date.now());
    expect(s.gitlab).toBeNull();
    expect(Object.keys(s.sources).some((n) => n.startsWith("gitlab"))).toBe(false);
    expect(r.gitlab).toBeNull();
    expect(calls).toEqual([]);
  });

  it("setGitlab starts a loop that ingests units; setGitlab(null) stops it and removes the source", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { client, polls } = fakeClient();
    const r = await startWith(client);
    r.setGitlab(config());
    await vi.advanceTimersByTimeAsync(0);
    const s = r.hub.state(Date.now());
    expect(s.gitlab?.user).toBe("h2k");
    expect(s.gitlab?.units.map((u) => u.state)).toEqual(["failed"]);
    expect(s.sources.gitlab?.health).toBe("ok");
    expect(r.gitlab).not.toBeNull();
    // the next pass follows after the poll delay
    const before = polls.length;
    await vi.advanceTimersByTimeAsync(GITLAB_SLOW_MS);
    expect(polls.length).toBeGreaterThan(before);

    r.setGitlab(null);
    const off = r.hub.state(Date.now());
    expect(off.gitlab).toBeNull();
    expect(off.sources.gitlab).toBeUndefined();
    expect(r.gitlab).toBeNull();
    const after = polls.length;
    await vi.advanceTimersByTimeAsync(3 * GITLAB_SLOW_MS);
    expect(polls.length).toBe(after);
  });

  it("a pass in flight when GitLab is switched off publishes nothing and schedules nothing", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let release!: () => void;
    const gate = new Promise<void>((res) => {
      release = res;
    });
    const { client, calls, polls } = fakeClient(gate);
    const r = await startWith(client);
    r.setGitlab(config());
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(["user"]);
    r.setGitlab(null);
    release();
    await vi.advanceTimersByTimeAsync(0);
    const s = r.hub.state(Date.now());
    expect(s.gitlab).toBeNull();
    expect(s.sources.gitlab).toBeUndefined();
    const seen = polls.length;
    await vi.advanceTimersByTimeAsync(3 * GITLAB_SLOW_MS);
    expect(polls.length).toBe(seen);
  });

  it("a new config replaces the old poller; the old pass cannot publish any more", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let release!: () => void;
    const gate = new Promise<void>((res) => {
      release = res;
    });
    const slow = fakeClient(gate);
    const fast = fakeClient();
    const clients = [slow.client, fast.client];
    running = await startHub({
      port: 0,
      token: "t",
      sources: [],
      usage: null,
      createClient: () => clients.shift() as GitlabClient,
    });
    running.setGitlab(config());
    await vi.advanceTimersByTimeAsync(0);
    running.setGitlab({ ...config(), origin: "https://other.example.com" });
    await vi.advanceTimersByTimeAsync(0);
    expect(running.hub.state(Date.now()).gitlab?.user).toBe("h2k");
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(slow.calls).toEqual(["user"]);
    // never two passes at once: only the new loop keeps polling
    const n = slow.polls.length;
    await vi.advanceTimersByTimeAsync(GITLAB_SLOW_MS);
    expect(slow.polls.length).toBe(n);
  });

  it("after a switch-off the old pass neither calls its client nor saves", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let release!: () => void;
    const gate = new Promise<void>((res) => {
      release = res;
    });
    const old = fakeClient(gate);
    const saves: string[] = [];
    const r = await startWith(old.client);
    r.setGitlab(config(saves));
    await vi.advanceTimersByTimeAsync(0);
    expect(old.calls).toEqual(["user"]);
    r.setGitlab(null);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(old.calls).toEqual(["user"]);
    expect(saves).toEqual([]);
    expect(r.hub.state(Date.now()).gitlab).toBeNull();
  });

  it("after a replacement the old pass neither calls its client nor saves over the new state", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let release!: () => void;
    const gate = new Promise<void>((res) => {
      release = res;
    });
    const old = fakeClient(gate, "old-user");
    const next = fakeClient(undefined, "new-user");
    const clients = [old.client, next.client];
    running = await startHub({
      port: 0,
      token: "t",
      sources: [],
      usage: null,
      createClient: () => clients.shift() as GitlabClient,
    });
    const oldSaves: string[] = [];
    running.setGitlab(config(oldSaves));
    await vi.advanceTimersByTimeAsync(0);
    running.setGitlab(config());
    await vi.advanceTimersByTimeAsync(0);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(old.calls).toEqual(["user"]);
    expect(oldSaves).toEqual([]);
    expect(running.hub.state(Date.now()).gitlab?.user).toBe("new-user");
  });

  it("an invalid address on replacement clears the view and keeps the error", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { client } = fakeClient();
    let bad = false;
    running = await startHub({
      port: 0,
      token: "t",
      sources: [],
      usage: null,
      createClient: () => {
        if (bad) throw new Error("GitLab origin must be https");
        return client;
      },
    });
    running.setGitlab(config());
    await vi.advanceTimersByTimeAsync(0);
    expect(running.hub.state(Date.now()).gitlab).not.toBeNull();
    bad = true;
    running.setGitlab({ ...config(), origin: "http://gl.example.com" });
    const s = running.hub.state(Date.now());
    expect(s.gitlab).toBeNull();
    expect(s.sources.gitlab?.error).toBe("invalid address");
    expect(running.gitlab).toBeNull();
  });

  it("seen and refreshUnit reach the poller", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { client } = fakeClient();
    const r = await startWith(client);
    r.setGitlab(config());
    await vi.advanceTimersByTimeAsync(0);
    const id = r.hub.state(Date.now()).gitlab?.units[0]?.id as string;
    await r.gitlab?.seen(id);
    expect(r.hub.state(Date.now()).gitlab?.units[0]?.seen).toBe(true);
    await expect(r.gitlab?.targetUrl(id)).resolves.toBe(failed.webUrl);
    await expect(r.gitlab?.refreshUnit(id)).resolves.toBeUndefined();
  });

  it("the debug page lists units without URLs or tokens", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { client } = fakeClient();
    const r = await startWith(client);
    r.setGitlab(config());
    await vi.advanceTimersByTimeAsync(0);
    const html = renderDebugHtml(r.hub.state(Date.now()), "Europe/Berlin");
    expect(html).toContain("<h2>GitLab</h2>");
    expect(html).toContain("h2k");
    expect(html).toContain("failed");
    expect(html).toContain("2027-01-15");
    expect(html).not.toContain("https://");
    expect(html).not.toContain("test-token-not-real");
    expect(html).not.toContain("gl.example.com");
    // off: no section at all
    expect(renderDebugHtml(new Hub().state(1))).not.toContain("GitLab");
  });

  it("state.json carries gitlab when on", async () => {
    const { client } = fakeClient();
    const r = await startWith(client);
    const url = `http://127.0.0.1:${r.port}/debug/state.json`;
    expect(((await (await fetch(url)).json()) as { gitlab: unknown }).gitlab).toBeNull();
    r.setGitlab(config());
    const deadline = Date.now() + 3_000;
    type Body = { gitlab: { user: string; units: { target: Record<string, unknown> }[] } | null };
    let text = "";
    let body: Body = { gitlab: null };
    while (Date.now() < deadline && !body.gitlab?.units.length) {
      await new Promise((res) => setTimeout(res, 20));
      text = await (await fetch(url)).text();
      body = JSON.parse(text) as Body;
    }
    expect(body.gitlab?.user).toBe("h2k");
    // the endpoint has no token: units carry no pipeline URL there (the deck still has them)
    expect(body.gitlab?.units[0]?.target).toEqual({ projectId: 1, pipelineId: 5, failed: true });
    expect(text).not.toContain("gl.example.com");
    expect(r.hub.state(Date.now()).gitlab?.units[0]?.target.webUrl).toBe(failed.webUrl);
  });
});
