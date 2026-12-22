import {
  GITLAB_TLS_ERROR,
  GITLAB_TOKEN_REJECTED,
  type GitlabClient,
  type GitlabResult,
  type GitlabRuntimeConfig,
  PipelinesBoard,
  type ProjectInfo,
  type RunningPipelines,
} from "@vibetribe/pipelines";
import { describe, expect, it, vi } from "vitest";
import { GitlabController } from "../src/gitlab/controller";
import type { GitlabControllerDeps } from "../src/gitlab/controller-deps";
import type { GitlabPanelView } from "../src/gitlab/panel";
import {
  followGitlab,
  type GitlabSettings,
  GitlabSettingsCopy,
  gitlabSettingsOf,
} from "../src/gitlab/settings";
import { GitlabTokenStore, type RunPowerShell, type TokenFs } from "../src/gitlab/token-store";

const ORIGIN = "https://gl.example.com";
const OTHER = "https://gitlab.h2k.test";
const PATH = "C:/fake/.vibetribe/gitlab-token";
/** Made up; long enough that any four characters of it are distinctive. */
const TOKEN = "Zq7Xv9Kd3Wm2Rt8YpL4n";
const NEW_TOKEN = "Hb5Nc2Lq8Tx4Vw6Jr1Pm";

const at = (over: Partial<GitlabSettings> = {}): GitlabSettings => ({
  enabled: true,
  origin: ORIGIN,
  projects: [],
  ...over,
});

/** DPAPI stand-in: base64 both ways, so the blob is never the token in the clear. */
function fakeDpapi(fail: { protect: boolean; unprotect?: boolean } = { protect: false }) {
  const run: RunPowerShell = async (script, stdin) => {
    if (script.includes("::Protect(")) {
      if (fail.protect) return { code: 1, stdout: "" };
      return { code: 0, stdout: Buffer.from(stdin, "utf8").toString("base64") };
    }
    if (fail.unprotect) return { code: null, stdout: "" };
    return { code: 0, stdout: Buffer.from(stdin.trim(), "base64").toString("utf8") };
  };
  const files = new Map<string, string>();
  const fs: TokenFs = {
    read: async (p) => files.get(p) ?? null,
    write: async (p, t) => void files.set(p, t),
    remove: async (p) => void files.delete(p),
  };
  return { run, fs, files };
}

const ok = <T>(value: T): GitlabResult<T> => ({ kind: "ok", value });
const app: ProjectInfo = { id: 42, name: "app", path: "h2k/app", defaultBranch: "main" };

function fakeClient(): GitlabClient {
  return {
    user: async () => ok({ username: "h2k", tokenExpiresAt: null }),
    project: async (idOrPath) =>
      idOrPath === "h2k/app" || idOrPath === 42 ? ok(app) : { kind: "not_found" },
    pipelines: async () => ok([]),
    pipeline: async () => ({ kind: "not_found" }),
    firstFailedJobUrl: async () => ok(null),
    branchExists: async () => ok(true),
    tagExists: async () => ok(false),
    mergeRequestOpen: async () => ok(true),
  };
}

function harness(o: { protectFails?: boolean } = {}) {
  const fail = { protect: o.protectFails ?? false, unprotect: false };
  const dpapi = fakeDpapi(fail);
  const lines: string[] = [];
  const log = (l: string) => lines.push(l);
  const tokens = new GitlabTokenStore({ path: PATH, run: dpapi.run, fs: dpapi.fs, log });
  const board = new PipelinesBoard();
  const started: (Omit<GitlabRuntimeConfig, "storage"> | null)[] = [];
  const pipelines: RunningPipelines = {
    set: (c) => {
      started.push(c === null ? null : { origin: c.origin, token: c.token, projects: c.projects });
      if (c === null) board.clear();
    },
    api: null,
    stop: () => {},
  };
  const views: GitlabPanelView[] = [];
  const written: GitlabSettings[] = [];
  const memory: string[] = [];
  const timers: { ms: number; fire: () => void; cancelled: boolean }[] = [];
  const deps: GitlabControllerDeps = {
    pipelines,
    board,
    tokens,
    storage: { load: async () => null, save: async (t) => void memory.push(t) },
    publish: (v) => views.push(v),
    writeSettings: async (s) => void written.push(s),
    client: fakeClient,
    now: () => 1_000,
    later: (ms, fire) => {
      const t = { ms, fire, cancelled: false };
      timers.push(t);
      return {
        cancel: () => {
          t.cancelled = true;
        },
      };
    },
    log,
  };
  const controller = new GitlabController(deps);
  /** Fires the newest timer, then waits until the controller has nothing queued. */
  const retry = async () => {
    timers.at(-1)?.fire();
    await controller.handle({ type: "refresh" });
  };
  const last = (): GitlabPanelView => views[views.length - 1] as GitlabPanelView;
  return {
    controller,
    board,
    started,
    views,
    last,
    written,
    lines,
    memory,
    files: dpapi.files,
    tokens,
    fail,
    timers,
    retry,
  };
}

/** Stream Deck without GitLab settings, and the copy file of an earlier version holding `copy`. */
function firstStart(h: ReturnType<typeof harness>, copy: unknown) {
  const file = { load: async () => JSON.stringify(copy), save: async () => {} };
  followGitlab(
    { getGlobalSettings: async () => ({}), onDidReceiveGlobalSettings: () => {} },
    (s) => void h.controller.apply(s),
    () => {},
    { copy: new GitlabSettingsCopy(file, () => {}), restore: async () => {} },
  );
}

describe("GitlabController", () => {
  it("a fresh plugin takes over the saved GitLab setup", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    expect(h.controller.hasToken()).toBe(false);
    firstStart(h, { enabled: true, origin: ORIGIN, projects: [42] });
    await vi.waitFor(() =>
      expect(h.started).toEqual([{ origin: ORIGIN, token: TOKEN, projects: [42] }]),
    );
    expect(h.controller.hasToken()).toBe(true);
  });

  it("a copy with enabled false still starts polling", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    firstStart(h, { enabled: false, origin: ORIGIN, projects: [42] });
    await vi.waitFor(() =>
      expect(h.started).toEqual([{ origin: ORIGIN, token: TOKEN, projects: [42] }]),
    );
  });

  it("no token means no runtime and no client", async () => {
    const h = harness();
    const client = vi.fn(fakeClient);
    const c = new GitlabController({
      pipelines: { set: (cfg) => h.started.push(cfg), api: null, stop: () => {} },
      board: h.board,
      tokens: h.tokens,
      storage: { load: async () => null, save: async () => {} },
      later: () => ({ cancel: () => {} }),
      publish: () => {},
      writeSettings: async () => {},
      client,
      log: () => {},
    });
    await c.apply(at({ projects: [42] }));
    await c.handle({ type: "add-project", path: "h2k/app" });
    await c.apply(at({ projects: [42] }));
    expect(h.started.every((cfg) => cfg === null)).toBe(true);
    expect(client).not.toHaveBeenCalled();
    expect(c.hasToken()).toBe(false);
  });

  it("the same settings with a running token restart nothing", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(at({ projects: [42] }));
    const load = vi.spyOn(h.tokens, "load");
    await h.controller.apply(at({ projects: [42] }));
    expect(h.started).toHaveLength(1);
    expect(load).not.toHaveBeenCalled();
  });

  it("the same settings again start polling once a token became readable", async () => {
    const h = harness();
    const load = vi.spyOn(h.tokens, "load").mockResolvedValueOnce(null);
    await h.controller.apply(at({ projects: [42] }));
    expect(h.started).toEqual([null]);
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(at({ projects: [42] }));
    expect(load).toHaveBeenCalledTimes(2);
    expect(h.started.at(-1)).toEqual({ origin: ORIGIN, token: TOKEN, projects: [42] });
  });

  it("a stored token that is unreadable for now is read again until polling starts", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    h.fail.unprotect = true;
    await h.controller.apply(at({ projects: [42] }));
    expect(h.started).toEqual([null]);
    expect(h.lines).toContain("gitlab token: unreadable");
    await h.retry();
    expect(h.controller.hasToken()).toBe(false);
    h.fail.unprotect = false;
    await h.retry();
    expect(h.started.at(-1)).toEqual({ origin: ORIGIN, token: TOKEN, projects: [42] });
    expect(h.last()).toMatchObject({ token: "ok" });
    expect(h.timers).toHaveLength(2);
  });

  it("waits longer after each failed read, at most ten minutes", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    h.fail.unprotect = true;
    await h.controller.apply(at());
    for (let i = 0; i < 6; i++) await h.retry();
    expect(h.timers.map((t) => t.ms / 1_000)).toEqual([30, 60, 120, 240, 480, 600, 600]);
  });

  it("a successful read starts the waiting times over", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    h.fail.unprotect = true;
    await h.controller.apply(at());
    await h.retry();
    h.fail.unprotect = false;
    await h.retry();
    h.fail.unprotect = true;
    vi.spyOn(h.tokens, "clear").mockRejectedValue(new Error("busy"));
    await h.controller.apply(at({ origin: OTHER }));
    expect(h.timers.map((t) => t.ms / 1_000)).toEqual([30, 60, 30]);
  });

  it("a read that fails after stop is not repeated", async () => {
    const h = harness();
    let reject = (_: Error): void => {};
    vi.spyOn(h.tokens, "load").mockReturnValue(
      new Promise((_, no) => {
        reject = no;
      }),
    );
    const applied = h.controller.apply(at());
    await vi.waitFor(() => expect(h.tokens.load).toHaveBeenCalled());
    h.controller.stop();
    reject(new Error("token unreadable"));
    await applied;
    expect(h.timers).toEqual([]);
  });

  it("without a stored token nothing is read again", async () => {
    const h = harness();
    await h.controller.apply(at());
    expect(h.timers).toEqual([]);
  });

  it("a settings delivery while a read is due leaves one timer, stop leaves none", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    h.fail.unprotect = true;
    await h.controller.apply(at());
    await h.controller.apply(at());
    expect(h.timers.map((t) => t.cancelled)).toEqual([true, false]);
    h.controller.stop();
    expect(h.timers.map((t) => t.cancelled)).toEqual([true, true]);
  });

  it("a due read brings no old token back after a new one, a failed save or a failed remove", async () => {
    const start = async () => {
      const h = harness();
      await h.tokens.save(ORIGIN, TOKEN);
      h.fail.unprotect = true;
      await h.controller.apply(at());
      h.fail.unprotect = false;
      return h;
    };
    const entered = await start();
    await entered.controller.handle({ type: "token", token: NEW_TOKEN, origin: ORIGIN });
    await entered.retry();
    expect(entered.started.at(-1)).toMatchObject({ token: NEW_TOKEN });
    expect(entered.started).toHaveLength(2);

    const unsaved = await start();
    unsaved.fail.protect = true;
    vi.spyOn(unsaved.tokens, "clear").mockRejectedValue(new Error("busy"));
    await unsaved.controller.handle({ type: "token", token: NEW_TOKEN, origin: ORIGIN });
    await unsaved.retry();
    expect(unsaved.controller.hasToken()).toBe(false);
    await unsaved.controller.apply(at());
    expect(unsaved.controller.hasToken()).toBe(false);

    const kept = await start();
    vi.spyOn(kept.tokens, "clear").mockRejectedValue(new Error("busy"));
    await kept.controller.handle({ type: "remove-token" });
    await kept.retry();
    expect(kept.controller.hasToken()).toBe(false);
  });

  it("a token entered without one stored starts polling with it", async () => {
    const h = harness();
    await h.controller.apply(at({ projects: [42] }));
    expect(h.last()).toMatchObject({ origin: ORIGIN, token: "none" });
    await h.controller.handle({ type: "token", token: `  ${TOKEN}\n`, origin: ORIGIN });
    expect(h.started.at(-1)).toEqual({ origin: ORIGIN, token: TOKEN, projects: [42] });
    expect(h.last()).toMatchObject({ token: "ok", message: { ok: true, text: "Token saved" } });
    expect(h.controller.hasToken()).toBe(true);
  });

  it("a token that cannot be removed says so and keeps polling stopped", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(at({ projects: [42] }));
    vi.spyOn(h.tokens, "clear").mockRejectedValue(new Error("keychain locked"));
    await h.controller.handle({ type: "remove-token" });
    expect(h.last().message).toEqual({ ok: false, text: "Token not removed" });
    expect(h.started.at(-1)).toBeNull();
    expect(h.controller.hasToken()).toBe(false);
    expect(h.files.size).toBe(1);
    await h.controller.apply(at({ projects: [42] }));
    await h.controller.apply(at({ projects: [7] }));
    expect(h.started.at(-1)).toBeNull();
    expect(h.controller.hasToken()).toBe(false);
    // a token entered afterwards polls again
    await h.controller.handle({ type: "token", token: NEW_TOKEN, origin: ORIGIN });
    expect(h.started.at(-1)).toEqual({ origin: ORIGIN, token: NEW_TOKEN, projects: [7] });
  });

  it("logs once that nothing polls, not on every settings delivery", async () => {
    const h = harness();
    await h.controller.apply(at());
    await h.controller.apply(at());
    await h.controller.apply(at({ projects: [7] }));
    expect(h.lines.filter((l) => l === "gitlab: not polling")).toHaveLength(1);
  });

  it("remove-token stops the runtime, deletes the stored token and keeps the settings", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(at({ projects: [42] }));
    const clear = vi.spyOn(h.tokens, "clear");
    await h.controller.handle({ type: "remove-token" });
    expect(clear).toHaveBeenCalledTimes(1);
    expect(h.files.size).toBe(0);
    expect(h.written).toEqual([]);
    expect(h.started.at(-1)).toBeNull();
    expect(h.board.state(1_000).view).toBeNull();
    expect(h.controller.hasToken()).toBe(false);
    expect(h.last()).toMatchObject({
      origin: ORIGIN,
      token: "none",
      projects: [{ id: 42 }],
      message: { ok: true, text: "Token removed" },
    });
  });

  it("a new token after remove-token restarts polling with the same settings", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(at({ projects: [42] }));
    await h.controller.handle({ type: "remove-token" });
    // Stream Deck echoes the unchanged settings in between
    await h.controller.apply(at({ projects: [42] }));
    await h.controller.handle({ type: "token", token: NEW_TOKEN, origin: ORIGIN });
    expect(h.started.at(-1)).toEqual({ origin: ORIGIN, token: NEW_TOKEN, projects: [42] });
    const count = h.started.length;
    await h.controller.apply(at({ projects: [42] }));
    expect(h.started).toHaveLength(count);
  });

  it("changing the origin discards the token", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(at());
    expect(h.started.at(-1)).toMatchObject({ token: TOKEN });
    await h.controller.apply(at({ origin: OTHER }));
    expect(h.files.size).toBe(0);
    expect(h.started.at(-1)).toBeNull();
    expect(h.last()).toMatchObject({ origin: OTHER, token: "none" });
    // back to the first origin: the token is gone for good
    await h.controller.apply(at());
    expect(h.started.at(-1)).toBeNull();
  });

  it("changing the origin empties the projects and drops the remembered units", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(at());
    await h.controller.handle({ type: "add-project", path: "h2k/app" });
    expect(h.last().projects.map((p) => p.id)).toEqual([42]);
    h.written.length = 0;

    await h.controller.apply(at({ origin: OTHER, projects: [42] }));
    expect(h.written).toEqual([at({ origin: OTHER, projects: [] })]);
    expect(h.last()).toMatchObject({ origin: OTHER, projects: [] });
    expect(h.memory.map((t) => JSON.parse(t))).toEqual([
      { v: 1, origin: OTHER, units: [], ended: [], answered: [], projects: [] },
    ]);
    expect(h.lines).toContain("gitlab address changed: token, projects and units discarded");

    // the written settings come back: nothing more is dropped or written
    await h.controller.apply(at({ origin: OTHER, projects: [] }));
    expect(h.written).toHaveLength(1);
    expect(h.memory).toHaveLength(1);
  });

  it("a token that cannot be saved leaves no old token behind and polling stopped", async () => {
    const h = harness({ protectFails: true });
    h.files.set(
      PATH,
      Buffer.from(JSON.stringify({ v: 1, origin: ORIGIN, token: "old" })).toString("base64"),
    );
    await h.controller.apply(at());
    expect(h.started.at(-1)).toMatchObject({ token: "old" });
    await h.controller.handle({ type: "token", token: TOKEN, origin: ORIGIN });
    expect(h.files.size).toBe(0);
    expect(h.started.at(-1)).toBeNull();
    expect(h.controller.hasToken()).toBe(false);
    expect(h.last()).toMatchObject({
      token: "not_saved",
      message: { ok: false, text: "Token not saved" },
    });
  });

  it("refuses an empty token or one with inner whitespace without saving it", async () => {
    const h = harness();
    await h.controller.apply(at());
    for (const token of ["", "   ", "abc def", "abc\tdef"]) {
      await h.controller.handle({ type: "token", token, origin: ORIGIN });
      expect(h.last().message).toEqual({ ok: false, text: "Token not saved" });
    }
    expect(h.files.size).toBe(0);
  });

  it("refuses a token for another address or for none and keeps the working one", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(at());
    const file = h.files.get(PATH);
    for (const origin of [OTHER, null]) {
      await h.controller.handle({ type: "refresh" });
      await h.controller.handle({ type: "token", token: NEW_TOKEN, origin });
      expect(h.last().message).toEqual({ ok: false, text: "Token not saved" });
    }
    expect(h.files.get(PATH)).toBe(file);
    expect(h.started).toEqual([{ origin: ORIGIN, token: TOKEN, projects: [] }]);
    const said = h.lines.join("\n");
    expect(said).not.toContain(NEW_TOKEN);
    expect(said).not.toContain(OTHER);
  });

  it("add-project stores the numeric id and shows name and default branch, or the error", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(at());
    await h.controller.handle({ type: "add-project", path: " h2k/app " });
    expect(h.written.at(-1)).toEqual(at({ projects: [42] }));
    expect(h.started.at(-1)).toEqual({ origin: ORIGIN, token: TOKEN, projects: [42] });
    expect(h.last().projects).toEqual([
      { id: 42, name: "app", defaultBranch: "main", error: null },
    ]);
    expect(h.last().message).toEqual({ ok: true, text: "Added app" });

    await h.controller.handle({ type: "add-project", path: "42" });
    expect(h.last().message).toEqual({ ok: false, text: "Already added" });
    expect(h.written).toHaveLength(1);

    await h.controller.handle({ type: "add-project", path: "h2k/missing" });
    expect(h.last().message).toEqual({ ok: false, text: "Project not found" });
    expect(h.written).toHaveLength(1);

    h.board.gitlab({
      user: "h2k",
      tokenExpiresAt: null,
      units: [],
      projects: [{ id: 42, name: "app", error: "No access", lastAt: null }],
    });
    await h.controller.handle({ type: "refresh" });
    expect(h.last().projects).toEqual([
      { id: 42, name: "app", defaultBranch: "main", error: "No access" },
    ]);
    expect(h.last().user).toBe("h2k");

    await h.controller.handle({ type: "remove-project", id: 42 });
    expect(h.written.at(-1)).toEqual(at({ projects: [] }));
    expect(h.last().projects).toEqual([]);
  });

  it("add-project without a token asks for one", async () => {
    const h = harness();
    await h.controller.apply(at());
    await h.controller.handle({ type: "add-project", path: "h2k/app" });
    expect(h.last().message).toEqual({ ok: false, text: "Set a token first" });
    expect(h.written).toEqual([]);
  });

  it("the panel view and the log never contain the token or any part of it", async () => {
    const h = harness();
    await h.controller.apply(at());
    await h.controller.handle({ type: "token", token: TOKEN, origin: ORIGIN });
    await h.controller.handle({ type: "add-project", path: "h2k/app" });
    await h.controller.handle({ type: "add-project", path: TOKEN });
    h.board.markError(GITLAB_TOKEN_REJECTED);
    await h.controller.handle({ type: "refresh" });
    expect(h.last().token).toBe("rejected");
    await h.controller.apply(at({ origin: OTHER }));
    await h.controller.handle({ type: "token", token: `${TOKEN} x`, origin: OTHER });
    await h.controller.handle({ type: "remove-token" });

    const out = [...h.views.map((v) => JSON.stringify(v)), ...h.lines].join("\n");
    for (let i = 0; i + 4 <= TOKEN.length; i++) expect(out).not.toContain(TOKEN.slice(i, i + 4));
    expect(h.lines.join("\n")).not.toContain("example.com");
    expect(h.views.length).toBeGreaterThan(5);
  });

  it("shows the source's connection error", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(at());
    expect(h.last().error).toBeNull();
    h.board.markError(GITLAB_TLS_ERROR);
    await h.controller.handle({ type: "refresh" });
    expect(h.last()).toMatchObject({ token: "ok", error: "TLS error" });
  });

  it("publishes again when the GitLab state changes, only then", async () => {
    const h = harness();
    await h.controller.apply(at());
    const stop = h.controller.watch();
    const before = h.views.length;
    h.board.gitlab({ user: "h2k", tokenExpiresAt: 5, units: [], projects: [] });
    expect(h.views.length).toBe(before + 1);
    expect(h.last()).toMatchObject({ user: "h2k", tokenExpiresAt: 5 });
    h.board.gitlab({ user: "h2k", tokenExpiresAt: 5, units: [], projects: [] });
    expect(h.views.length).toBe(before + 1);
    stop();
  });

  it("after a restart, names a project and its default branch as the poller saw them", async () => {
    const h = harness();
    await h.controller.apply(at({ projects: [42] }));
    h.board.gitlab({
      user: "h2k",
      tokenExpiresAt: null,
      units: [],
      projects: [{ id: 42, name: "app", defaultBranch: "develop", error: null, lastAt: null }],
    });
    await h.controller.handle({ type: "refresh" });
    expect(h.last().projects).toEqual([
      { id: 42, name: "app", defaultBranch: "develop", error: null },
    ]);
  });

  it("the panel view has no switch", async () => {
    const h = harness();
    await h.controller.apply(gitlabSettingsOf(undefined));
    expect(h.last()).not.toHaveProperty("enabled");
  });
});
