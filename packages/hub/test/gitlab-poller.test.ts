import { afterEach, describe, expect, it, vi } from "vitest";
import type { GitlabClient } from "../src/gitlab/api";
import {
  GITLAB_AUTH_RETRY_MS,
  GITLAB_CONCURRENCY,
  GITLAB_FAST_MS,
  GITLAB_MAX_BACKOFF_MS,
  GITLAB_MAX_PROJECTS,
  GITLAB_PASS_MS,
  GITLAB_SLOW_MS,
  GITLAB_SOURCE,
  GitlabPoller,
  type GitlabSink,
  type GitlabView,
  OWN_WINDOW_MS,
} from "../src/gitlab/poller";
import type { GitlabResult, PipelineInfo, ProjectInfo } from "../src/gitlab/types";

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 5, 9);

const app: ProjectInfo = { id: 7, name: "app", path: "h2k/app", defaultBranch: "main" };

/** A pipeline as `GET /projects/:id/pipelines` lists it: no `user`, no `finished_at`. */
function pl(id: number, o: Partial<PipelineInfo> = {}): PipelineInfo {
  return {
    id,
    projectId: 7,
    ref: "main",
    status: "success",
    source: "push",
    webUrl: `https://gl.example.com/h2k/app/-/pipelines/${id}`,
    updatedAt: T0,
    finishedAt: null,
    username: null,
    ...o,
  };
}
/** An own pipeline in a list: the `username=` query filtered it, the item itself names nobody. */
const own = (id: number, ref: string, o: Partial<PipelineInfo> = {}) => pl(id, { ref, ...o });
/** The same pipeline from `GET /projects/:id/pipelines/:id`, which names its user and end. */
const single = (p: PipelineInfo, username = "h2k"): PipelineInfo => ({
  ...p,
  username,
  finishedAt: p.finishedAt ?? (p.status === "running" ? null : p.updatedAt),
});

const ok = <T>(value: T): GitlabResult<T> => ({ kind: "ok", value });

type Q = Parameters<GitlabClient["pipelines"]>[1];

/** A fake client: every call is recorded; behaviour comes from the overridable handlers. */
function fakeClient(over: Partial<GitlabClient> = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const base: GitlabClient = {
    user: async () => ok({ username: "h2k", tokenExpiresAt: null }),
    project: async (id) =>
      id === 7 || id === "h2k/app"
        ? ok(app)
        : ok({ id: Number(id), name: `p${id}`, path: `h2k/p${id}`, defaultBranch: "main" }),
    pipelines: async () => ok([]),
    pipeline: async () => ({ kind: "not_found" }),
    firstFailedJobUrl: async () => ok(null),
    branchExists: async () => ok(true),
    tagExists: async () => ok(false),
    mergeRequestOpen: async () => ok(true),
  };
  const impl = { ...base, ...over };
  const client = {} as GitlabClient;
  for (const name of Object.keys(base) as (keyof GitlabClient)[]) {
    // biome-ignore lint/suspicious/noExplicitAny: the recorder forwards any client call
    (client as any)[name] = (...args: unknown[]) => {
      calls.push({ name, args });
      // biome-ignore lint/suspicious/noExplicitAny: see above
      return (impl[name] as any)(...args);
    };
  }
  return { client, calls };
}

function setup(
  o: { client?: Partial<GitlabClient>; projects?: (number | string)[]; saved?: string | null } = {},
) {
  const { client, calls } = fakeClient(o.client);
  const views: GitlabView[] = [];
  const oks: number[] = [];
  const errors: string[] = [];
  const logs: string[] = [];
  const disk = { text: o.saved ?? null, saves: 0 };
  // a fixed clock: the units are built around T0, whatever the wall clock says
  const clock = { t: T0 };
  const sink: GitlabSink = {
    gitlab: (v) => views.push(v),
    markOk: (source, at) => {
      expect(source).toBe(GITLAB_SOURCE);
      oks.push(at);
    },
    markError: (source, message) => {
      expect(source).toBe(GITLAB_SOURCE);
      errors.push(message);
    },
  };
  const poller = new GitlabPoller({
    sink,
    client,
    origin: "https://gl.example.com",
    projects: o.projects ?? [7],
    storage: {
      load: async () => disk.text,
      save: async (t) => {
        disk.text = t;
        disk.saves++;
      },
    },
    log: (l) => logs.push(l),
    now: () => clock.t,
  });
  const last = () => views[views.length - 1] as GitlabView;
  const named = (name: string) => calls.filter((c) => c.name === name);
  return { poller, calls, views, oks, errors, logs, disk, last, named, clock };
}

/** Pipelines by query: main list, success check and own list. */
function lists(o: { main?: PipelineInfo[]; success?: PipelineInfo[]; own?: PipelineInfo[] }) {
  return async (_id: number, q: Q): Promise<GitlabResult<PipelineInfo[]>> => {
    if (q.username !== undefined) return ok(o.own ?? []);
    if (q.status === "success") return ok(o.success ?? []);
    return ok(o.main ?? []);
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("GitlabPoller", () => {
  it("first pass resolves projects, reads main and own pipelines and publishes units", async () => {
    const s = setup({
      client: {
        user: async () => ok({ username: "h2k", tokenExpiresAt: T0 + 30 * 24 * 60 * MIN }),
        pipelines: lists({
          main: [pl(5)],
          own: [own(9, "feat", { status: "running", finishedAt: null })],
        }),
      },
    });
    await s.poller.start();
    expect(s.views).toHaveLength(1);
    expect(s.last().units).toEqual([]);

    await s.poller.poll(T0);
    expect(s.named("user")).toHaveLength(1);
    expect(s.named("project").map((c) => c.args[0])).toEqual([7]);
    const queries = s.named("pipelines").map((c) => c.args);
    expect(queries).toContainEqual([7, { ref: "main", perPage: 5 }]);
    expect(queries).toContainEqual([
      7,
      { username: "h2k", updatedAfter: T0 - OWN_WINDOW_MS, perPage: 20 },
    ]);
    // the main unit is green: no repair check
    expect(queries.some(([, q]) => (q as Q).status === "success")).toBe(false);

    const v = s.last();
    expect(v.user).toBe("h2k");
    expect(v.tokenExpiresAt).toBe(T0 + 30 * 24 * 60 * MIN);
    expect(v.projects).toEqual([{ id: 7, name: "app", defaultBranch: "main", error: null }]);
    expect(v.units.map((u) => [u.id, u.state, u.main, u.own])).toEqual([
      ["7:b:feat", "running", false, true],
      ["7:b:main", "success", true, false],
    ]);
    expect(s.oks).toEqual([T0]);
    expect(s.errors).toEqual([]);
    expect(s.disk.saves).toBe(1);
    expect(JSON.parse(s.disk.text as string).v).toBe(1);

    // the user and the projects are asked once, not every pass
    await s.poller.poll(T0 + MIN);
    expect(s.named("user")).toHaveLength(1);
    expect(s.named("project")).toHaveLength(1);
  });

  it("shows an own failing feature branch from list items that name no user", async () => {
    const s = setup({
      client: {
        pipelines: lists({ main: [pl(5)], own: [own(9, "feat", { status: "failed" })] }),
        // the remembered red is asked for directly; that answer names the user
        pipeline: async (_p, id) => ok(single(own(id, "feat", { status: "failed" }))),
      },
    });
    await s.poller.start();
    await s.poller.poll(T0);
    expect(s.last().units.map((u) => [u.id, u.state, u.own, u.main])).toEqual([
      ["7:b:feat", "failed", true, false],
      ["7:b:main", "success", false, true],
    ]);
  });

  it("start shows the remembered units once the projects are known", async () => {
    const first = setup({ client: { pipelines: lists({ main: [pl(5, { status: "failed" })] }) } });
    await first.poller.start();
    await first.poller.poll(T0);
    const s = setup({ saved: first.disk.text, client: { pipelines: async () => ok([]) } });
    await s.poller.start();
    await s.poller.poll(T0 + MIN);
    expect(s.last().units.map((u) => [u.id, u.state])).toEqual([["7:b:main", "failed"]]);
  });

  it("does not load the remembered units of another GitLab address", async () => {
    const first = setup({ client: { pipelines: lists({ main: [pl(5, { status: "failed" })] }) } });
    await first.poller.start();
    await first.poller.poll(T0);
    const saved = JSON.parse(first.disk.text as string);
    expect(saved.origin).toBe("https://gl.example.com");
    const s = setup({
      saved: JSON.stringify({ ...saved, origin: "https://gitlab.h2k.test" }),
      client: { pipelines: async () => ok([]) },
    });
    await s.poller.start();
    await s.poller.poll(T0 + MIN);
    expect(s.last().units).toEqual([]);
    expect(s.logs).toContain("gitlab: pipeline memory is for another address, starting empty");
  });

  it("polls fast while something runs and slowly otherwise", async () => {
    let running = true;
    const s = setup({
      client: {
        pipelines: async (_id, q) =>
          ok(
            q.username !== undefined
              ? [own(9, "feat", running ? { status: "running", finishedAt: null } : {})]
              : [pl(5)],
          ),
      },
    });
    await s.poller.start();
    expect(await s.poller.poll(T0)).toBe(GITLAB_FAST_MS);
    running = false;
    expect(await s.poller.poll(T0 + MIN)).toBe(GITLAB_SLOW_MS);
  });

  it("uses status=success to find the repair on a busy branch", async () => {
    let main = [pl(10, { status: "failed" })];
    let success: PipelineInfo[] = [];
    const s = setup({ client: { pipelines: async (id, q) => lists({ main, success })(id, q) } });
    await s.poller.start();
    await s.poller.poll(T0);
    expect(s.last().units[0]?.state).toBe("failed");

    // five newer pipelines run; the repair (12) is not among the latest five
    main = [16, 15, 14, 13, 11].map((id) => pl(id, { status: "running", finishedAt: null }));
    success = [pl(12)];
    s.calls.length = 0;
    await s.poller.poll(T0 + MIN);
    expect(s.named("pipelines").map((c) => c.args)).toContainEqual([
      7,
      { ref: "main", status: "success", source: "push", perPage: 1 },
    ]);
    expect(s.last().units[0]?.state).not.toBe("failed");

    // green now: no further repair checks
    s.calls.length = 0;
    await s.poller.poll(T0 + 2 * MIN);
    expect(s.named("pipelines").some((c) => (c.args[1] as Q).status === "success")).toBe(false);
  });

  it("asks for the repair per source of the red unit, so a schedule success hides nothing", async () => {
    let main = [pl(10, { status: "failed" }), pl(11, { status: "failed", source: "schedule" })];
    // the newest success of the branch is a nightly; the push repair (13) is older
    const successes = [pl(14, { source: "schedule" }), pl(13, { source: "web" })];
    const s = setup({
      client: {
        pipelines: async (_id, q) => {
          if (q.username !== undefined) return ok([]);
          if (q.status !== "success") return ok(main);
          const hits = successes.filter((p) => q.source === undefined || p.source === q.source);
          return ok(hits.slice(0, q.perPage));
        },
      },
    });
    await s.poller.start();
    await s.poller.poll(T0);
    const repairs = () =>
      s
        .named("pipelines")
        .map((c) => c.args[1] as Q)
        .filter((q) => q.status === "success")
        .map((q) => q.source)
        .sort();
    expect(repairs()).toEqual(["push", "schedule", "web"]);
    const state = (id: string) => s.last().units.find((u) => u.id === id)?.state;
    expect(state("7:b:main")).toBe("success");
    expect(state("7:b:main:schedule")).toBe("success");

    // only the push unit is red: only push and web are asked
    main = [pl(20, { status: "failed" })];
    s.calls.length = 0;
    await s.poller.poll(T0 + MIN);
    expect(repairs()).toEqual(["push", "web"]);
    expect(state("7:b:main")).toBe("failed");
  });

  it("refreshes a running pipeline that fell out of the latest five", async () => {
    let main = [pl(10, { status: "running", finishedAt: null })];
    const s = setup({
      client: {
        pipelines: async (id, q) => lists({ main })(id, q),
        pipeline: async (_p, id) => ok(single(pl(id, { updatedAt: T0 + 2 * MIN }), "someone")),
      },
    });
    await s.poller.start();
    expect(await s.poller.poll(T0)).toBe(GITLAB_FAST_MS);
    // it is in the list: nothing is asked directly
    expect(s.named("pipeline")).toEqual([]);

    // five nightlies push it out of the list
    main = [15, 14, 13, 12, 11].map((id) => pl(id, { source: "schedule" }));
    expect(await s.poller.poll(T0 + 2 * MIN)).toBe(GITLAB_SLOW_MS);
    expect(s.named("pipeline").map((c) => c.args)).toEqual([[7, 10]]);
    expect(s.last().units.find((u) => u.id === "7:b:main")?.state).toBe("success");
  });

  it("runs at most four calls at once and stops at the pass deadline", async () => {
    vi.useFakeTimers();
    let active = 0;
    let most = 0;
    let started = 0;
    const slow = async (): Promise<GitlabResult<PipelineInfo[]>> => {
      started++;
      active++;
      most = Math.max(most, active);
      await new Promise((r) => setTimeout(r, 8_000));
      active--;
      return ok([]);
    };
    const projects = Array.from({ length: 16 }, (_, i) => i + 1);
    const s = setup({ projects, client: { pipelines: slow } });
    await s.poller.start();
    let done = false;
    const pass = s.poller.poll(T0).then((d) => {
      done = true;
      return d;
    });
    await vi.advanceTimersByTimeAsync(GITLAB_PASS_MS - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await pass;
    expect(done).toBe(true);
    expect(most).toBe(GITLAB_CONCURRENCY);
    // calls start at 0, 8 and 16 s; 32 list calls, 12 started, 8 finished
    expect(started).toBe(12);
    expect(s.logs).toContain("gitlab: pass deadline hit, 24 calls skipped");
    // the pass still publishes what it has
    expect(s.views).toHaveLength(2);
  });

  it("caps projects at twenty", async () => {
    const projects = Array.from({ length: 25 }, (_, i) => i + 100);
    const s = setup({ projects });
    await s.poller.start();
    await s.poller.poll(T0);
    expect(s.named("project").map((c) => c.args[0])).toEqual(
      projects.slice(0, GITLAB_MAX_PROJECTS),
    );
    expect(s.last().projects).toHaveLength(GITLAB_MAX_PROJECTS);
    expect(s.logs).toContain("gitlab: 5 projects ignored, at most 20");
    expect(s.logs.join("\n")).not.toMatch(/p12[0-4]|h2k/);
  });

  it("after a rejected token only asks /user every ten minutes", async () => {
    let valid = false;
    const s = setup({
      client: {
        user: async () =>
          valid ? ok({ username: "h2k", tokenExpiresAt: null }) : { kind: "unauthorized" },
        pipelines: lists({ main: [pl(5)] }),
      },
    });
    await s.poller.start();
    expect(await s.poller.poll(T0)).toBe(GITLAB_AUTH_RETRY_MS);
    expect(await s.poller.poll(T0 + 10 * MIN)).toBe(GITLAB_AUTH_RETRY_MS);
    expect(s.calls.map((c) => c.name)).toEqual(["user", "user"]);
    expect(s.errors).toEqual(["token rejected", "token rejected"]);
    expect(s.last().user).toBeNull();
    expect(s.oks).toEqual([]);

    valid = true;
    expect(await s.poller.poll(T0 + 20 * MIN)).toBe(GITLAB_SLOW_MS);
    expect(s.named("pipelines").length).toBeGreaterThan(0);
    expect(s.last().user).toBe("h2k");
    expect(s.oks).toEqual([T0 + 20 * MIN]);
  });

  it("backs off on 429 honouring Retry-After and on 5xx, up to ten minutes", async () => {
    const answers: GitlabResult<PipelineInfo[]>[] = [
      { kind: "rate_limited", retryAfterMs: null },
      { kind: "error", message: "HTTP 503" },
      { kind: "error", message: "HTTP 502" },
      { kind: "rate_limited", retryAfterMs: 900_000 },
      { kind: "rate_limited", retryAfterMs: 1_000 },
    ];
    let current: GitlabResult<PipelineInfo[]> = ok([pl(5)]);
    const s = setup({
      client: {
        pipelines: async (_id, q) => (q.username !== undefined ? ok([]) : current),
      },
    });
    await s.poller.start();
    const delays: number[] = [];
    for (const a of answers) {
      current = a;
      delays.push(await s.poller.poll(T0 + delays.length * MIN));
    }
    current = ok([pl(5)]);
    delays.push(await s.poller.poll(T0 + 10 * MIN));
    expect(delays).toEqual([
      2 * GITLAB_SLOW_MS,
      GITLAB_MAX_BACKOFF_MS,
      GITLAB_MAX_BACKOFF_MS,
      900_000,
      GITLAB_MAX_BACKOFF_MS,
      GITLAB_SLOW_MS,
    ]);
    expect(s.errors).toEqual([
      "rate limited",
      "HTTP 503",
      "HTTP 502",
      "rate limited",
      "rate limited",
    ]);
    expect(s.oks).toEqual([T0 + 10 * MIN]);

    // from the fast pace the doubling starts at 30 s
    const f = setup({
      client: {
        pipelines: async (_id, q) =>
          q.username !== undefined
            ? ok([own(9, "feat", { status: "running", finishedAt: null })])
            : current,
      },
    });
    await f.poller.start();
    current = ok([pl(5)]);
    expect(await f.poller.poll(T0)).toBe(GITLAB_FAST_MS);
    current = { kind: "error", message: "HTTP 500" };
    expect(await f.poller.poll(T0 + MIN)).toBe(2 * GITLAB_FAST_MS);
    expect(await f.poller.poll(T0 + 2 * MIN)).toBe(4 * GITLAB_FAST_MS);
  });

  it("checks own red branches and MRs at most every ten minutes and ends them", async () => {
    let branch = true;
    let mr = true;
    const s = setup({
      client: {
        pipelines: lists({
          main: [pl(5)],
          own: [
            own(8, "feat", { status: "failed" }),
            own(9, "refs/merge-requests/4/head", { status: "failed" }),
          ],
        }),
        pipeline: async (projectId, id) =>
          ok(
            single(
              id === 8
                ? own(8, "feat", { status: "failed" })
                : own(id, "refs/merge-requests/4/head", { status: "failed", projectId }),
            ),
          ),
        branchExists: async () => ok(branch),
        mergeRequestOpen: async () => ok(mr),
      },
    });
    await s.poller.start();
    await s.poller.poll(T0);
    expect(s.named("branchExists").map((c) => c.args)).toEqual([[7, "feat"]]);
    expect(s.named("mergeRequestOpen").map((c) => c.args)).toEqual([[7, 4]]);
    // the remembered reds are asked for directly
    expect(
      s
        .named("pipeline")
        .map((c) => c.args)
        .sort(),
    ).toEqual([
      [7, 8],
      [7, 9],
    ]);

    branch = false;
    mr = false;
    await s.poller.poll(T0 + 5 * MIN);
    expect(s.named("branchExists")).toHaveLength(1);
    expect(
      s
        .last()
        .units.map((u) => u.id)
        .sort(),
    ).toEqual(["7:b:feat", "7:b:main", "7:mr4"]);

    await s.poller.poll(T0 + 10 * MIN);
    expect(s.named("branchExists")).toHaveLength(2);
    expect(s.named("mergeRequestOpen")).toHaveLength(2);
    expect(s.last().units.map((u) => u.id)).toEqual(["7:b:main"]);
  });

  it("keeps a red tag pipeline: the branch check misses, the tag check finds it", async () => {
    const s = setup({
      client: {
        pipelines: lists({ main: [pl(5)], own: [own(8, "api-1.2.3", { status: "failed" })] }),
        pipeline: async () => ok(single(own(8, "api-1.2.3", { status: "failed" }))),
        branchExists: async () => ok(false),
        tagExists: async () => ok(true),
      },
    });
    await s.poller.start();
    await s.poller.poll(T0);
    expect(s.named("tagExists").map((c) => c.args)).toEqual([[7, "api-1.2.3"]]);
    expect(s.last().units.map((u) => u.id)).toContain("7:b:api-1.2.3");

    // a known tag is not checked again
    await s.poller.poll(T0 + 10 * MIN);
    expect(s.named("branchExists")).toHaveLength(1);
    expect(s.named("tagExists")).toHaveLength(1);
    expect(s.last().units.map((u) => u.id)).toContain("7:b:api-1.2.3");
  });

  it("leaves a unit open when the tag check fails", async () => {
    const s = setup({
      client: {
        pipelines: lists({ main: [pl(5)], own: [own(8, "feat", { status: "failed" })] }),
        pipeline: async () => ok(single(own(8, "feat", { status: "failed" }))),
        branchExists: async () => ok(false),
        tagExists: async () => ({ kind: "error", message: "timeout" }),
      },
    });
    await s.poller.start();
    await s.poller.poll(T0);
    expect(s.last().units.map((u) => u.id)).toContain("7:b:feat");
  });

  it("does not end a unit when the project itself did not answer in the same pass", async () => {
    let lost = false;
    const s = setup({
      client: {
        pipelines: async (id, q) =>
          lost && q.username === undefined
            ? { kind: "not_found" }
            : lists({ main: [pl(5)], own: [own(8, "feat", { status: "failed" })] })(id, q),
        branchExists: async () => ok(!lost),
      },
    });
    await s.poller.start();
    await s.poller.poll(T0);
    lost = true;
    await s.poller.poll(T0 + 10 * MIN);
    expect(s.named("branchExists")).toHaveLength(2);
    expect(s.last().units.map((u) => u.id)).toContain("7:b:feat");
    expect(s.last().projects).toEqual([
      { id: 7, name: "app", defaultBranch: "main", error: "Not found" },
    ]);
    expect(s.logs).toContain("gitlab: 1 end checks left open, project not reachable");
  });

  it("targetUrl falls back to the pipeline when the job lookup is slow or empty", async () => {
    vi.useFakeTimers();
    let job: () => Promise<GitlabResult<string | null>> = async () => ok(null);
    const s = setup({
      client: {
        pipelines: lists({ main: [pl(10, { status: "failed" })], own: [own(9, "feat")] }),
        firstFailedJobUrl: () => job(),
      },
    });
    await s.poller.start();
    await s.poller.poll(T0);
    const pipelineUrl = pl(10).webUrl;

    expect(await s.poller.targetUrl("7:b:main")).toBe(pipelineUrl);

    job = async () => ok("https://gl.example.com/h2k/app/-/jobs/77");
    expect(await s.poller.targetUrl("7:b:main")).toBe("https://gl.example.com/h2k/app/-/jobs/77");

    job = () =>
      new Promise((r) =>
        setTimeout(() => r(ok("https://gl.example.com/h2k/app/-/jobs/78")), 3_000),
      );
    const slow = s.poller.targetUrl("7:b:main");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await slow).toBe(pipelineUrl);

    job = async () => ({ kind: "error", message: "timeout" });
    expect(await s.poller.targetUrl("7:b:main")).toBe(pipelineUrl);

    // a green unit has no failed job to look for
    s.calls.length = 0;
    expect(await s.poller.targetUrl("7:b:feat")).toBe(own(9, "feat").webUrl);
    expect(s.named("firstFailedJobUrl")).toHaveLength(0);
    expect(await s.poller.targetUrl("7:b:nope")).toBeNull();

    // the injected clock decides: an hour after it ended the green own unit is gone
    s.clock.t = T0 + 61 * MIN;
    expect(await s.poller.targetUrl("7:b:feat")).toBeNull();
  });

  it("seen marks the unit, saves and publishes", async () => {
    const s = setup({ client: { pipelines: lists({ main: [pl(10, { status: "failed" })] }) } });
    await s.poller.start();
    await s.poller.poll(T0);
    expect(s.last().units[0]?.seen).toBe(false);
    const saves = s.disk.saves;
    await s.poller.seen("7:b:main", T0 + MIN);
    expect(s.last().units[0]?.seen).toBe(true);
    expect(s.disk.saves).toBe(saves + 1);
  });

  it("refreshUnit asks again at most every 30 s per unit", async () => {
    let main = [pl(10, { status: "failed" })];
    const s = setup({ client: { pipelines: async (id, q) => lists({ main })(id, q) } });
    await s.poller.start();
    await s.poller.poll(T0);
    main = [pl(11, { status: "running", finishedAt: null }), pl(10, { status: "failed" })];
    s.calls.length = 0;
    await s.poller.refreshUnit("7:b:main", T0 + MIN);
    expect(s.calls.length).toBeGreaterThan(0);
    expect(s.last().units[0]?.fixRunning).toBe(true);

    s.calls.length = 0;
    await s.poller.refreshUnit("7:b:main", T0 + MIN + 29_000);
    expect(s.calls).toHaveLength(0);
    await s.poller.refreshUnit("7:b:main", T0 + MIN + 30_000);
    expect(s.calls.length).toBeGreaterThan(0);
  });

  it("never puts a token or a URL into markError or the log", async () => {
    const leak = "https://gl.example.com/api/v4/projects/7?private_token=glpat-SECRETSECRET";
    const s = setup({
      client: {
        pipelines: async () => ({ kind: "error", message: leak }),
        project: async (id) => (id === 8 ? { kind: "error", message: leak } : ok(app)),
        branchExists: async () => ({ kind: "error", message: leak }),
      },
      projects: [7, 8],
    });
    await s.poller.start();
    await s.poller.poll(T0);
    const said = [...s.errors, ...s.logs].join("\n");
    expect(s.errors.length).toBeGreaterThan(0);
    expect(said).not.toMatch(/https?:|glpat|SECRET|gl\.example|h2k|app/);
    expect(JSON.stringify(s.last().projects)).not.toMatch(/https?:|glpat|SECRET/);
  });

  it("passes TLS error on as the source error", async () => {
    const s = setup({ client: { user: async () => ({ kind: "error", message: "TLS error" }) } });
    await s.poller.start();
    await s.poller.poll(T0);
    expect(s.errors).toEqual(["TLS error"]);
  });

  it("treats a token revoked mid-session as rejected and recovers with all projects", async () => {
    let revoked = false;
    let p8: GitlabResult<ProjectInfo> = { kind: "error", message: "timeout" };
    const s = setup({
      projects: [7, 8],
      client: {
        user: async () =>
          revoked ? { kind: "unauthorized" } : ok({ username: "h2k", tokenExpiresAt: null }),
        project: async (id) => (id === 7 ? ok(app) : revoked ? { kind: "unauthorized" } : p8),
        pipelines: async (id, q) =>
          revoked ? { kind: "unauthorized" } : lists({ main: [pl(5)] })(id, q),
      },
    });
    await s.poller.start();
    await s.poller.poll(T0); // project 8 times out and stays pending
    revoked = true;
    expect(await s.poller.poll(T0 + 10 * MIN)).toBe(GITLAB_AUTH_RETRY_MS);
    expect(s.errors[s.errors.length - 1]).toBe("token rejected");
    expect(s.last().user).toBeNull();
    // the remembered units stay
    expect(s.last().units.map((u) => u.id)).toEqual(["7:b:main"]);

    s.calls.length = 0;
    expect(await s.poller.poll(T0 + 20 * MIN)).toBe(GITLAB_AUTH_RETRY_MS);
    expect(s.calls.map((c) => c.name)).toEqual(["user"]);

    revoked = false;
    p8 = ok({ id: 8, name: "lib", path: "h2k/lib", defaultBranch: "main" });
    s.calls.length = 0;
    const oks = s.oks.length;
    expect(await s.poller.poll(T0 + 30 * MIN)).toBe(GITLAB_SLOW_MS);
    // project 8 got "No access" only from the rejected token: it is asked again
    expect(s.named("project").map((c) => c.args[0])).toEqual([8]);
    expect(
      s
        .named("pipelines")
        .map((c) => c.args[0])
        .sort(),
    ).toEqual([7, 7, 8, 8]);
    expect(s.last().projects).toEqual([
      { id: 7, name: "app", defaultBranch: "main", error: null },
      { id: 8, name: "lib", defaultBranch: "main", error: null },
    ]);
    expect(s.last().user).toBe("h2k");
    expect(s.oks).toHaveLength(oks + 1);
  });

  it("keeps a 401 of one project on that project while /user stays ok", async () => {
    const s = setup({
      projects: [7, 8],
      client: {
        pipelines: async (id, q) =>
          id === 8 ? { kind: "unauthorized" } : lists({ main: [pl(5)] })(id, q),
      },
    });
    await s.poller.start();
    expect(await s.poller.poll(T0)).toBe(GITLAB_SLOW_MS);
    // one extra /user tells the project's 401 from a revoked token
    expect(s.named("user")).toHaveLength(2);
    expect(s.errors).toEqual([]);
    expect(s.oks).toEqual([T0]);
    expect(s.last().user).toBe("h2k");
    expect(s.last().projects).toEqual([
      { id: 7, name: "app", defaultBranch: "main", error: null },
      { id: 8, name: "p8", defaultBranch: "main", error: "No access" },
    ]);
  });
});
