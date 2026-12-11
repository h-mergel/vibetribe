import {
  GITLAB_NO_TOKEN,
  GITLAB_SOURCE,
  GITLAB_TLS_ERROR,
  GITLAB_TOKEN_REJECTED,
  type GitlabClient,
  type GitlabResult,
  type GitlabRuntimeConfig,
  Hub,
  type ProjectInfo,
} from "@vibetribe/hub";
import { describe, expect, it, vi } from "vitest";
import {
  GitlabController,
  type GitlabControllerDeps,
  type GitlabPanelView,
} from "../src/gitlab/controller";
import {
  followGitlab,
  GITLAB_DEFAULT_ORIGIN,
  GITLAB_SETTINGS_KEY,
  type GitlabSettings,
  gitlabSettingsOf,
} from "../src/gitlab/settings";
import { GitlabTokenStore, type RunPowerShell, type TokenFs } from "../src/gitlab/token-store";
import {
  INSPECTOR_MESSAGE_FAILED,
  onInspectorMessage,
  routeInspectorMessage,
} from "../src/inspector-router";

const ORIGIN = "https://gl.example.com";
const OTHER = "https://gitlab.h2k.test";
const PATH = "C:/fake/.vibetribe/gitlab-token";
/** Made up; long enough that any four characters of it are distinctive. */
const TOKEN = "Zq7Xv9Kd3Wm2Rt8YpL4n";

const on = (over: Partial<GitlabSettings> = {}): GitlabSettings => ({
  enabled: true,
  origin: ORIGIN,
  projects: [],
  ...over,
});

/** DPAPI stand-in: base64 both ways, so the blob is never the token in the clear. */
function fakeDpapi(fail = { protect: false }) {
  const run: RunPowerShell = async (script, stdin) => {
    if (script.includes("::Protect(")) {
      if (fail.protect) return { code: 1, stdout: "" };
      return { code: 0, stdout: Buffer.from(stdin, "utf8").toString("base64") };
    }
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
  const dpapi = fakeDpapi({ protect: o.protectFails ?? false });
  const lines: string[] = [];
  const log = (l: string) => lines.push(l);
  const tokens = new GitlabTokenStore({ path: PATH, run: dpapi.run, fs: dpapi.fs, log });
  const hub = new Hub();
  const started: (Omit<GitlabRuntimeConfig, "storage"> | null)[] = [];
  const running = {
    hub,
    setGitlab: (c: GitlabRuntimeConfig | null) => {
      started.push(c === null ? null : { origin: c.origin, token: c.token, projects: c.projects });
      hub.clearGitlab();
    },
  };
  const views: GitlabPanelView[] = [];
  const written: GitlabSettings[] = [];
  const clients: { origin: string; token: string }[] = [];
  const memory: string[] = [];
  const deps: GitlabControllerDeps = {
    hub: running,
    tokens,
    storage: { load: async () => null, save: async (t) => void memory.push(t) },
    publish: (v) => views.push(v),
    writeSettings: async (s) => void written.push(s),
    client: (origin, token) => {
      clients.push({ origin, token });
      return fakeClient();
    },
    now: () => 1_000,
    log,
  };
  const controller = new GitlabController(deps);
  const last = (): GitlabPanelView => views[views.length - 1] as GitlabPanelView;
  return {
    controller,
    hub,
    started,
    views,
    last,
    written,
    lines,
    files: dpapi.files,
    tokens,
    memory,
  };
}

describe("gitlabSettingsOf", () => {
  it("defaults to off on gitlab.com without projects; a non-https or malformed origin falls back", () => {
    const def = { enabled: false, origin: GITLAB_DEFAULT_ORIGIN, projects: [] };
    expect(GITLAB_SETTINGS_KEY).toBe("gitlab");
    expect(GITLAB_DEFAULT_ORIGIN).toBe("https://gitlab.com");
    expect(gitlabSettingsOf(undefined)).toEqual(def);
    expect(gitlabSettingsOf({ gitlab: "on" })).toEqual(def);
    expect(
      gitlabSettingsOf({ gitlab: { enabled: true, origin: `${ORIGIN}/`, projects: [3, 1] } }),
    ).toEqual({ enabled: true, origin: ORIGIN, projects: [3, 1] });
    for (const origin of [
      "http://gl.example.com",
      "gl.example.com",
      `${ORIGIN}/group`,
      `${ORIGIN}?a=1`,
      "https://u:p@gl.example.com",
      7,
    ]) {
      expect(gitlabSettingsOf({ gitlab: { enabled: true, origin } }).origin).toBe(
        GITLAB_DEFAULT_ORIGIN,
      );
    }
    // only positive integer ids, each once
    expect(gitlabSettingsOf({ gitlab: { projects: [1, "2", 1, -3, 2.5, 0, 9] } }).projects).toEqual(
      [1, 9],
    );
    expect(gitlabSettingsOf({ gitlab: { enabled: "true" } }).enabled).toBe(false);
  });

  it("followGitlab applies the saved settings, then every change", async () => {
    const listeners: ((ev: { settings: unknown }) => void)[] = [];
    const applied: GitlabSettings[] = [];
    followGitlab(
      {
        getGlobalSettings: async () => ({
          gitlab: { enabled: true, origin: ORIGIN, projects: [1] },
        }),
        onDidReceiveGlobalSettings: (l) => listeners.push(l),
      },
      (s) => applied.push(s),
      () => {},
    );
    await vi.waitFor(() => expect(applied).toHaveLength(1));
    listeners[0]?.({ settings: {} });
    await vi.waitFor(() => expect(applied).toEqual([on({ projects: [1] }), gitlabSettingsOf({})]));
  });
});

describe("GitlabController", () => {
  it("off removes the source; on with a token starts it; on without a token shows Set token", async () => {
    const h = harness();
    // off at the same address: switching on is not an address change
    await h.controller.apply(gitlabSettingsOf({ gitlab: { origin: ORIGIN } }));
    expect(h.started).toEqual([null]);
    expect(h.hub.state(1_000).gitlab).toBeNull();
    expect(h.last()).toMatchObject({ enabled: false, token: "none" });

    // on, but no token stored: the source exists and is down with "no token"
    await h.controller.apply(on({ projects: [42] }));
    let s = h.hub.state(1_000);
    expect(s.gitlab).toEqual({ user: null, tokenExpiresAt: null, units: [], projects: [] });
    expect(s.sources[GITLAB_SOURCE]?.error).toBe(GITLAB_NO_TOKEN);
    expect(h.last()).toMatchObject({ enabled: true, origin: ORIGIN, token: "none" });

    // a token entered now starts polling with it
    await h.controller.handle({ type: "token", token: `  ${TOKEN}\n` });
    expect(h.started.at(-1)).toEqual({ origin: ORIGIN, token: TOKEN, projects: [42] });
    expect(h.last()).toMatchObject({ token: "ok", message: { ok: true, text: "Token saved" } });

    // off again: the source goes
    await h.controller.apply(on({ enabled: false, projects: [42] }));
    expect(h.started.at(-1)).toBeNull();
    s = h.hub.state(1_000);
    expect(s.gitlab).toBeNull();
    expect(s.sources[GITLAB_SOURCE]).toBeUndefined();

    // after a restart the stored token is read once GitLab is on
    const again = harness();
    for (const [k, v] of h.files) again.files.set(k, v);
    await again.controller.apply(on({ projects: [42] }));
    expect(again.started).toEqual([{ origin: ORIGIN, token: TOKEN, projects: [42] }]);
    // the same settings again (e.g. another global setting changed) restart nothing
    await again.controller.apply(on({ projects: [42] }));
    expect(again.started).toHaveLength(1);
  });

  it("off never reads the token", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    const load = vi.spyOn(h.tokens, "load");
    await h.controller.apply(gitlabSettingsOf({ gitlab: { origin: ORIGIN } }));
    await h.controller.handle({ type: "refresh" });
    expect(load).not.toHaveBeenCalled();
  });

  it("changing the origin discards the token", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(on());
    expect(h.started.at(-1)).toMatchObject({ token: TOKEN });
    await h.controller.apply(on({ origin: OTHER }));
    expect(h.files.size).toBe(0);
    expect(h.started.at(-1)).toBeNull();
    expect(h.hub.state(1_000).sources[GITLAB_SOURCE]?.error).toBe(GITLAB_NO_TOKEN);
    expect(h.last()).toMatchObject({ origin: OTHER, token: "none" });
    // back to the first origin: the token is gone for good
    await h.controller.apply(on());
    expect(h.started.at(-1)).toBeNull();
  });

  it("changing the origin empties the projects and drops the remembered units", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(on());
    await h.controller.handle({ type: "add-project", path: "h2k/app" });
    expect(h.last().projects.map((p) => p.id)).toEqual([42]);
    h.written.length = 0;

    await h.controller.apply(on({ origin: OTHER, projects: [42] }));
    expect(h.written).toEqual([on({ origin: OTHER, projects: [] })]);
    expect(h.last()).toMatchObject({ origin: OTHER, projects: [] });
    expect(h.memory.map((t) => JSON.parse(t))).toEqual([
      { v: 1, origin: OTHER, units: [], ended: [] },
    ]);
    expect(h.lines).toContain("gitlab address changed: token, projects and units discarded");

    // the written settings come back: nothing more is dropped or written
    await h.controller.apply(on({ origin: OTHER, projects: [] }));
    expect(h.written).toHaveLength(1);
    expect(h.memory).toHaveLength(1);
  });

  it("remove-token clears the file and switches GitLab off", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(on({ projects: [42] }));
    await h.controller.handle({ type: "remove-token" });
    expect(h.files.size).toBe(0);
    expect(h.written).toEqual([on({ enabled: false, projects: [42] })]);
    expect(h.started.at(-1)).toBeNull();
    expect(h.hub.state(1_000).gitlab).toBeNull();
    expect(h.last()).toMatchObject({ enabled: false, token: "none" });
  });

  it("a token that cannot be saved leaves no old token behind and GitLab down", async () => {
    const h = harness({ protectFails: true });
    h.files.set(
      PATH,
      Buffer.from(JSON.stringify({ v: 1, origin: ORIGIN, token: "old" })).toString("base64"),
    );
    await h.controller.apply(on());
    expect(h.started.at(-1)).toMatchObject({ token: "old" });
    await h.controller.handle({ type: "token", token: TOKEN });
    expect(h.files.size).toBe(0);
    expect(h.started.at(-1)).toBeNull();
    expect(h.hub.state(1_000).sources[GITLAB_SOURCE]?.error).toBe(GITLAB_NO_TOKEN);
    expect(h.last()).toMatchObject({
      token: "not_saved",
      message: { ok: false, text: "Token not saved" },
    });
  });

  it("refuses an empty token or one with inner whitespace without saving it", async () => {
    const h = harness();
    await h.controller.apply(on());
    for (const token of ["", "   ", "abc def", "abc\tdef"]) {
      await h.controller.handle({ type: "token", token });
      expect(h.last().message).toEqual({ ok: false, text: "Token not saved" });
    }
    expect(h.files.size).toBe(0);
  });

  it("add-project stores the numeric id and shows name and default branch, or the error", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(on());
    await h.controller.handle({ type: "add-project", path: " h2k/app " });
    expect(h.written.at(-1)).toEqual(on({ projects: [42] }));
    expect(h.started.at(-1)).toEqual({ origin: ORIGIN, token: TOKEN, projects: [42] });
    expect(h.last().projects).toEqual([
      { id: 42, name: "app", defaultBranch: "main", error: null },
    ]);
    expect(h.last().message).toEqual({ ok: true, text: "Added app" });

    // the same project twice is stored once
    await h.controller.handle({ type: "add-project", path: "42" });
    expect(h.last().message).toEqual({ ok: false, text: "Already added" });
    expect(h.written).toHaveLength(1);

    await h.controller.handle({ type: "add-project", path: "h2k/missing" });
    expect(h.last().message).toEqual({ ok: false, text: "Project not found" });
    expect(h.written).toHaveLength(1);

    // the poller's error for a project shows next to it
    h.hub.ingestGitlab(
      {
        user: "h2k",
        tokenExpiresAt: null,
        units: [],
        projects: [{ id: 42, name: "app", error: "No access" }],
      },
      1_000,
    );
    await h.controller.handle({ type: "refresh" });
    expect(h.last().projects).toEqual([
      { id: 42, name: "app", defaultBranch: "main", error: "No access" },
    ]);
    expect(h.last().user).toBe("h2k");

    await h.controller.handle({ type: "remove-project", id: 42 });
    expect(h.written.at(-1)).toEqual(on({ projects: [] }));
    expect(h.last().projects).toEqual([]);
  });

  it("add-project without a token asks for one and calls nobody", async () => {
    const h = harness();
    await h.controller.apply(on());
    await h.controller.handle({ type: "add-project", path: "h2k/app" });
    expect(h.last().message).toEqual({ ok: false, text: "Set a token first" });
    expect(h.written).toEqual([]);
  });

  it("the panel view never contains the token or any part of it", async () => {
    const h = harness();
    await h.controller.apply(on());
    await h.controller.handle({ type: "token", token: TOKEN });
    await h.controller.handle({ type: "add-project", path: "h2k/app" });
    await h.controller.handle({ type: "add-project", path: TOKEN });
    h.hub.markError(GITLAB_SOURCE, GITLAB_TOKEN_REJECTED);
    await h.controller.handle({ type: "refresh" });
    expect(h.last().token).toBe("rejected");
    await h.controller.apply(on({ origin: OTHER }));
    await h.controller.handle({ type: "token", token: `${TOKEN} x` });
    await h.controller.handle({ type: "remove-token" });

    const out = [...h.views.map((v) => JSON.stringify(v)), ...h.lines].join("\n");
    for (let i = 0; i + 4 <= TOKEN.length; i++) expect(out).not.toContain(TOKEN.slice(i, i + 4));
    expect(h.views.length).toBeGreaterThan(5);
  });

  it("shows the connection error of the GitLab source, null while off", async () => {
    const h = harness();
    await h.tokens.save(ORIGIN, TOKEN);
    await h.controller.apply(on());
    expect(h.last().error).toBeNull();
    h.hub.ingestGitlab({ user: null, tokenExpiresAt: null, units: [], projects: [] }, 1_000);
    h.hub.markError(GITLAB_SOURCE, GITLAB_TLS_ERROR);
    await h.controller.handle({ type: "refresh" });
    expect(h.last()).toMatchObject({ token: "ok", error: "TLS error" });
    await h.controller.apply(on({ enabled: false }));
    expect(h.last().error).toBeNull();
  });

  it("watch does no GitLab work while GitLab is off", async () => {
    const h = harness();
    await h.controller.apply(gitlabSettingsOf({ gitlab: { origin: ORIGIN } }));
    const stop = h.controller.watch();
    const state = vi.spyOn(h.hub, "state");
    const before = h.views.length;
    h.hub.markOk("hooks:sim", 1_000);
    h.hub.markError(GITLAB_SOURCE, "network error");
    expect(state).not.toHaveBeenCalled();
    expect(h.views.length).toBe(before);
    stop();
  });

  it("publishes again when the hub's GitLab state changes, only then", async () => {
    const h = harness();
    await h.controller.apply(on());
    const stop = h.controller.watch();
    const before = h.views.length;
    h.hub.markOk("hooks:sim", 1_000);
    expect(h.views.length).toBe(before);
    h.hub.ingestGitlab({ user: "h2k", tokenExpiresAt: 5, units: [], projects: [] }, 1_000);
    expect(h.views.length).toBe(before + 1);
    expect(h.last()).toMatchObject({ user: "h2k", tokenExpiresAt: 5 });
    stop();
  });

  it("after a restart, names a project and its default branch as the poller saw them", async () => {
    const h = harness();
    await h.controller.apply(on({ projects: [42] }));
    h.hub.ingestGitlab(
      {
        user: "h2k",
        tokenExpiresAt: null,
        units: [],
        projects: [{ id: 42, name: "app", defaultBranch: "develop", error: null }],
      },
      1_000,
    );
    await h.controller.handle({ type: "refresh" });
    expect(h.last().projects).toEqual([
      { id: 42, name: "app", defaultBranch: "develop", error: null },
    ]);
  });
});

describe("routeInspectorMessage", () => {
  it("routes setup and gitlab messages and ignores the rest", () => {
    const setup: unknown[] = [];
    const gitlab: unknown[] = [];
    const r = { setup: (p: unknown) => setup.push(p), gitlab: (p: unknown) => gitlab.push(p) };
    routeInspectorMessage({ setup: "install" }, r);
    routeInspectorMessage({ gitlab: { type: "refresh" } }, r);
    routeInspectorMessage({ gitlab: { type: "token", token: "x" } }, r);
    routeInspectorMessage({ gitlab: { type: "remove-token" } }, r);
    routeInspectorMessage({ gitlab: { type: "add-project", path: "h2k/app" } }, r);
    routeInspectorMessage({ gitlab: { type: "remove-project", id: 42 } }, r);
    for (const junk of [
      null,
      "setup",
      [],
      {},
      { other: 1 },
      { gitlab: "refresh" },
      { gitlab: { type: "drop-tables" } },
      { gitlab: { type: "token", token: 5 } },
      { gitlab: { type: "add-project" } },
      { gitlab: { type: "remove-project", id: "42" } },
    ]) {
      routeInspectorMessage(junk, r);
    }
    expect(setup).toEqual([{ setup: "install" }]);
    expect(gitlab).toEqual([
      { type: "refresh" },
      { type: "token", token: "x" },
      { type: "remove-token" },
      { type: "add-project", path: "h2k/app" },
      { type: "remove-project", id: 42 },
    ]);
  });
});

describe("onInspectorMessage", () => {
  it("a handler that throws synchronously never reaches the SDK and logs nothing from the payload", () => {
    const lines: string[] = [];
    const boom = () => {
      throw new Error(`boom ${TOKEN}`);
    };
    for (const payload of [{ gitlab: { type: "token", token: TOKEN } }, { setup: TOKEN }]) {
      expect(() =>
        onInspectorMessage({ payload }, { setup: boom, gitlab: boom }, (l) => lines.push(l)),
      ).not.toThrow();
    }
    // reading the event itself is inside the guard too
    const bad = {
      get payload(): unknown {
        throw new Error(TOKEN);
      },
    };
    expect(() =>
      onInspectorMessage(bad, { setup: boom, gitlab: boom }, (l) => lines.push(l)),
    ).not.toThrow();
    expect(INSPECTOR_MESSAGE_FAILED).toBe("inspector message failed");
    expect(lines).toEqual(Array(3).fill("inspector message failed"));
  });

  it("routes like routeInspectorMessage and logs nothing when all is well", () => {
    const lines: string[] = [];
    const gitlab: unknown[] = [];
    onInspectorMessage(
      { payload: { gitlab: { type: "remove-token" } } },
      { setup: () => {}, gitlab: (p) => gitlab.push(p) },
      (l) => lines.push(l),
    );
    expect(gitlab).toEqual([{ type: "remove-token" }]);
    expect(lines).toEqual([]);
  });
});
