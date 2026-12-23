import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { svgDataUrl } from "@vibetribe/deck";
import { PARENT_CHECK_MS } from "@vibetribe/infra";
import {
  GITLAB_STALE_MS,
  type GitlabClient,
  type GitlabResult,
  type PipelineInfo,
  PipelinesBoard,
} from "@vibetribe/pipelines";
import { renderPipeline } from "@vibetribe/render/pipelines";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CiGlobalSettings, composeCi, TICK_MS } from "../src/compose";
import type { CiKeyPlacement } from "../src/deck/keys";
import { GITLAB_OPEN_REFUSED } from "../src/gitlab/open";
import type { GitlabTokens } from "../src/gitlab/tokens";
import { T0 } from "./fixtures";

const ORIGIN = "https://gl.example.com";
const HOST = "gl.example.com";
/** Made up; long enough that any part of it is distinctive. */
const TOKEN = "Zq7Xv9Kd3Wm2Rt8YpL4n";
const NEW_TOKEN = "Hb5Nc2Lq8Tx4Vw6Jr1Pm";
const JOB = `${ORIGIN}/h2k/shop-api/-/jobs/9`;

const ok = <T>(value: T): GitlabResult<T> => ({ kind: "ok", value });
const red: PipelineInfo = {
  id: 7,
  projectId: 42,
  ref: "main",
  status: "failed",
  source: "push",
  webUrl: `${ORIGIN}/h2k/shop-api/-/pipelines/7`,
  updatedAt: T0 - 60_000,
  finishedAt: T0 - 60_000,
  username: "h2k",
};

/** One project; `main` is its default branch's list on the first pass, later passes fail fast. */
function fakeClient(o: { main: PipelineInfo[]; jobUrl: string }) {
  let passes = 0;
  const client: GitlabClient = {
    user: async () => ok({ username: "h2k", tokenExpiresAt: null }),
    project: async () =>
      ok({ id: 42, name: "shop-api", path: "h2k/shop-api", defaultBranch: "main" }),
    pipelines: async (_id, q) => {
      if (q.ref === "main" && q.status === undefined) passes++;
      if (passes > 1) return { kind: "error", message: "boom" };
      return ok(q.ref === "main" && q.status === undefined ? o.main : []);
    },
    pipeline: async () => (o.main[0] ? ok(o.main[0]) : { kind: "not_found" }),
    firstFailedJobUrl: async () => ok(o.jobUrl),
    branchExists: async () => ok(true),
    tagExists: async () => ok(false),
    mergeRequestOpen: async () => ok(true),
  };
  return client;
}

const key = (id: string, role: CiKeyPlacement["role"], row: number): CiKeyPlacement => ({
  id,
  role,
  back: false,
  device: "mk2",
  deviceType: 0,
  row,
  column: 0,
});

// a test waits for file I/O up to twice, 4 s each
vi.setConfig({ testTimeout: 10_000 });

const dirs: string[] = [];
beforeEach(() => {
  vi.useFakeTimers({
    now: T0,
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  // a save may still be writing into it
  for (const d of dirs.splice(0))
    rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
});

function harness(
  o: {
    main?: PipelineInfo[];
    jobUrl?: string;
    parentAlive?: () => boolean;
    /** what Stream Deck holds; default: the GitLab settings */
    globals?: Record<string, unknown>;
    /** written to `gitlab-settings.json` before start */
    copy?: unknown;
    token?: boolean;
    tokenUnreadable?: boolean;
    openFails?: boolean;
  } = {},
) {
  const passed = vi.spyOn(PipelinesBoard.prototype, "markOk");
  const dataDir = mkdtempSync(join(tmpdir(), "vt-ci-compose-"));
  dirs.push(dataDir);
  if (o.copy !== undefined)
    writeFileSync(join(dataDir, "gitlab-settings.json"), JSON.stringify(o.copy));
  const written: Record<string, unknown>[] = [];
  let clients = 0;
  const calls: string[] = [];
  const lines: string[] = [];
  const images = new Map<string, string[]>();
  const opened: string[] = [];
  const stored = new Map(o.token === false ? [] : [[ORIGIN, TOKEN]]);
  const tokens: GitlabTokens = {
    save: async (origin, token) => {
      calls.push("save");
      stored.set(origin, token);
      return "saved";
    },
    load: async (origin) => {
      calls.push("load");
      if (o.tokenUnreadable) throw new Error("token unreadable");
      return stored.get(origin) ?? null;
    },
    clear: async () => stored.clear(),
  };
  const settings: CiGlobalSettings = {
    getGlobalSettings: async () => {
      calls.push("getGlobalSettings");
      return o.globals ?? { gitlab: { origin: ORIGIN, projects: [42] } };
    },
    onDidReceiveGlobalSettings: () => {},
    setGlobalSettings: async (s) => void written.push(s),
  };
  let parentGone = 0;
  const app = composeCi({
    surface: {
      setImage: (id, image) => {
        images.set(id, [...(images.get(id) ?? []), image]);
        return true;
      },
      openUrl: (url) => {
        if (o.openFails) throw new Error(url);
        opened.push(url);
      },
      showAlert: () => {},
      switchProfile: () => {},
    },
    dataDir,
    tokens,
    settings,
    publish: () => calls.push("publish"),
    log: (l) => lines.push(l),
    now: Date.now,
    createClient: () => {
      clients++;
      return fakeClient({ main: o.main ?? [red], jobUrl: o.jobUrl ?? JOB });
    },
    ...(o.parentAlive ? { parentAlive: o.parentAlive } : {}),
    onParentGone: () => parentGone++,
  });
  const memory = join(dataDir, "pipelines.json");
  /** Lets file I/O and due timers run without moving the fake clock; gives up after real time. */
  const until = async (check: () => boolean, what: string): Promise<void> => {
    const end = performance.now() + 4_000;
    while (performance.now() < end) {
      if (check()) return;
      await new Promise((r) => setImmediate(r));
      await vi.advanceTimersByTimeAsync(0);
    }
    throw new Error(`never: ${what}`);
  };
  return {
    app,
    lines,
    opened,
    written,
    calls,
    clients: () => clients,
    memory,
    until,
    count: () => [...images.values()].reduce((n, l) => n + l.length, 0),
    last: (id: string) => images.get(id)?.at(-1) ?? "",
    gone: () => parentGone,
    /** settings read, token loaded, one good pass saved and on the board (the file is there earlier) */
    started: async () => {
      app.followSettings();
      await until(() => passed.mock.calls.length > 0, "first pass");
      for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    },
  };
}

const live = (health: "ok" | "stale"): string =>
  svgDataUrl(renderPipeline({ kind: "pipelines", top: null, others: [], overflow: 0, health }, {}));

describe("composeCi", () => {
  it("stop drops the pending read of an unreadable token", async () => {
    const h = harness({ tokenUnreadable: true });
    h.app.followSettings();
    await h.until(() => h.lines.includes("gitlab token: unreadable"), "token read");
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    h.app.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("the plugin stops when its parent is gone", async () => {
    const h = harness({ parentAlive: () => false });
    h.app.keyAppeared(key("live", "pipelines", 0));
    await vi.advanceTimersByTimeAsync(PARENT_CHECK_MS);
    expect(h.lines).toContain("Stream Deck is gone: stopping");
    expect(h.gone()).toBe(1);
    const frames = h.count();
    await vi.advanceTimersByTimeAsync(10 * TICK_MS);
    expect(h.count()).toBe(frames);
  });

  it("a key turns stale without any event", async () => {
    const h = harness({ main: [] });
    h.app.keyAppeared(key("live", "pipelines", 0));
    await h.started();
    await vi.advanceTimersByTimeAsync(GITLAB_STALE_MS - 1_000);
    expect(h.last("live")).toBe(live("ok"));
    await vi.advanceTimersByTimeAsync(2 * TICK_MS + 1_000);
    expect(h.last("live")).toBe(live("stale"));
  });

  it("with empty settings the copy starts polling and goes back to Stream Deck", async () => {
    const h = harness({ globals: {}, copy: { enabled: true, origin: ORIGIN, projects: [42] } });
    h.app.keyAppeared(key("p0", "pipeline", 1));
    await h.started();
    expect(h.clients()).toBeGreaterThan(0);
    expect(h.written).toContainEqual({ gitlab: { enabled: true, origin: ORIGIN, projects: [42] } });
  });

  it("with empty settings and no token nothing reaches GitLab", async () => {
    const h = harness({ globals: {}, token: false });
    h.app.keyAppeared(key("live", "pipelines", 0));
    h.app.followSettings();
    await vi.advanceTimersByTimeAsync(200_000);
    for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
    expect(h.clients()).toBe(0);
    expect(existsSync(h.memory)).toBe(false);
  });

  it("stop() clears the interval", async () => {
    const h = harness();
    h.app.keyAppeared(key("live", "pipelines", 0));
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(h.count()).toBeGreaterThan(0);
    h.app.stop();
    const frames = h.count();
    await vi.advanceTimersByTimeAsync(10 * TICK_MS);
    expect(h.count()).toBe(frames);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("after stop() settings, inspector messages and a shown inspector do nothing", async () => {
    const h = harness();
    h.app.stop();
    h.app.followSettings();
    h.app.inspector({ gitlab: { type: "token", token: NEW_TOKEN, origin: ORIGIN } });
    h.app.inspector({ gitlab: { type: "refresh" } });
    h.app.inspectorAppeared();
    for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
    expect(h.calls).toEqual([]);
    expect(h.clients()).toBe(0);
  });

  it("pressing a failed unit opens its job on the configured origin and marks it seen", async () => {
    const h = harness();
    h.app.keyAppeared(key("p0", "pipeline", 1));
    await h.started();
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(decodeURIComponent(h.last("p0"))).toContain("shop-api");
    expect(readFileSync(h.memory, "utf8")).not.toMatch(/"seenAt":\d/);
    h.app.press("p0", "short");
    await h.until(() => /"seenAt":\d/.test(readFileSync(h.memory, "utf8")), "seen saved");
    expect(h.opened).toEqual([JOB]);
  });

  it("a page on another origin is refused with one log line", async () => {
    const h = harness({ jobUrl: "https://elsewhere.example/h2k/shop-api/-/jobs/9" });
    h.app.keyAppeared(key("p0", "pipeline", 1));
    await h.started();
    await vi.advanceTimersByTimeAsync(TICK_MS);
    h.app.press("p0", "short");
    await h.until(() => h.lines.includes(GITLAB_OPEN_REFUSED), "refused");
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    expect(h.opened).toEqual([]);
    expect(h.lines.filter((l) => l === GITLAB_OPEN_REFUSED)).toHaveLength(1);
    expect(h.lines.filter((l) => l.includes("open_pipeline"))).toEqual([]);
    expect(readFileSync(h.memory, "utf8")).not.toMatch(/"seenAt":\d/);
  });

  it("an entry that throws logs the error's name only", () => {
    const h = harness();
    const bad = key("p0", "pipeline", 1);
    Object.defineProperty(bad, "device", {
      get: () => {
        throw new Error("https://gl.example.com/secret");
      },
    });
    h.app.keyAppeared(bad);
    expect(h.lines).toEqual(["keyAppeared p0 failed: Error"]);
  });

  it("a failing open leaves one fixed line and marks nothing seen", async () => {
    const h = harness({ openFails: true });
    h.app.keyAppeared(key("p0", "pipeline", 1));
    await h.started();
    await vi.advanceTimersByTimeAsync(TICK_MS);
    h.app.press("p0", "short");
    await h.until(() => h.lines.includes("open_pipeline open failed"), "open failed");
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    expect(h.lines.filter((l) => l.includes("open_pipeline"))).toEqual([
      "open_pipeline open failed",
    ]);
    expect(readFileSync(h.memory, "utf8")).not.toMatch(/"seenAt":\d/);
  });

  it("the log never contains the token or the origin", async () => {
    const h = harness();
    h.app.keyAppeared(key("p0", "pipeline", 1));
    await h.started();
    await vi.advanceTimersByTimeAsync(TICK_MS);
    h.app.press("p0", "short");
    await h.until(() => h.opened.length === 1, "opened");
    h.app.inspector({ gitlab: { type: "token", token: NEW_TOKEN, origin: ORIGIN } });
    h.app.inspector({ gitlab: { type: "refresh" } });
    h.app.inspectorAppeared();
    await vi.advanceTimersByTimeAsync(200_000);
    for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
    expect(h.lines.length).toBeGreaterThan(0);
    for (const line of h.lines) {
      expect(line).not.toContain(TOKEN);
      expect(line).not.toContain(NEW_TOKEN);
      expect(line).not.toContain(HOST);
      expect(line).not.toContain("shop-api");
    }
  });
});
