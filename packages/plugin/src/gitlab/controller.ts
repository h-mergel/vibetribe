import {
  emptyPipelineMemory,
  GITLAB_NO_TOKEN,
  GITLAB_SOURCE,
  GITLAB_TOKEN_REJECTED,
  type GitlabClient,
  type GitlabRuntimeConfig,
  type GitlabView,
  type Hub,
  type ProjectInfo,
  type RunningHub,
} from "@vibetribe/hub";
import type { GitlabSettings } from "./settings";
import type { GitlabTokens } from "./tokens";

/** What the property inspector asks for (inside `{gitlab: …}`, see `routeInspectorMessage`). */
export type GitlabRequest =
  | { type: "refresh" }
  | { type: "token"; token: string }
  | { type: "remove-token" }
  | { type: "add-project"; path: string }
  | { type: "remove-project"; id: number };

/**
 * What the property inspector shows. Never the token, nor any part of it. A type alias, not an
 * interface: the SDK sends only JSON-shaped values.
 */
export type GitlabPanelView = {
  enabled: boolean;
  origin: string;
  token: "none" | "ok" | "rejected" | "not_saved";
  user: string | null;
  tokenExpiresAt: number | null;
  projects: { id: number; name: string; defaultBranch: string; error: string | null }[];
  message: { ok: boolean; text: string } | null;
  /** The GitLab source's error, fixed words such as "TLS error" (never a URL or token); null while off. */
  error: string | null;
};

/** The part of `RunningHub` the controller uses; the real one satisfies it. */
export interface GitlabHub {
  setGitlab: RunningHub["setGitlab"];
  hub: Pick<Hub, "ingestGitlab" | "markError" | "state" | "onChange">;
}

export interface GitlabControllerDeps {
  hub: GitlabHub;
  tokens: GitlabTokens;
  /** where the poller keeps its units (`pipelines.json`) */
  storage: GitlabRuntimeConfig["storage"];
  /** to the open property inspector; must not throw */
  publish(view: GitlabPanelView): void;
  /** saves the GitLab part of the global settings */
  writeSettings(s: GitlabSettings): Promise<void>;
  /** a client for checking a project when it is added */
  client(origin: string, token: string): GitlabClient;
  now?: () => number;
  log: (l: string) => void;
}

/** Projects beyond this are refused when added (the poller ignores them anyway). */
export const GITLAB_PANEL_MAX_PROJECTS = 20;

const NOT_SAVED = "Token not saved";
const EMPTY_VIEW: GitlabView = { user: null, tokenExpiresAt: null, units: [], projects: [] };

const sameSettings = (a: GitlabSettings, b: GitlabSettings): boolean =>
  a.enabled === b.enabled &&
  a.origin === b.origin &&
  a.projects.length === b.projects.length &&
  a.projects.every((id, i) => id === b.projects[i]);

/** The message for a project GitLab did not give us; fixed words only. */
function projectFailure(kind: string): string {
  switch (kind) {
    case "not_found":
      return "Project not found";
    case "unauthorized":
      return "No access";
    case "rate_limited":
      return "GitLab busy, try again later";
    default:
      return "GitLab not reachable";
  }
}

/**
 * The GitLab switch, token and projects (spec §8). Off: the hub has no GitLab source and the token
 * is neither read nor kept. On with a token: the hub polls with it. On without one: the source
 * exists and is down with "no token", so the keys say "Set token". The token is decrypted once per
 * switch-on and only held in memory; log lines and the panel view never carry it. Every request
 * runs after the previous one, so two clicks never interleave.
 */
export class GitlabController {
  readonly #d: GitlabControllerDeps;
  readonly #now: () => number;
  #settings: GitlabSettings | null = null;
  #token: string | null = null;
  #notSaved = false;
  #message: GitlabPanelView["message"] = null;
  /** projects as GitLab named them when they were added */
  readonly #known = new Map<number, ProjectInfo>();
  #queue: Promise<void> = Promise.resolve();
  #lastPublished = "";

  constructor(d: GitlabControllerDeps) {
    this.#d = d;
    this.#now = d.now ?? Date.now;
  }

  /** Applies the saved settings; the same settings again only republish. Never rejects. */
  apply(s: GitlabSettings): Promise<void> {
    return this.#enqueue("gitlab settings", () => this.#apply(s));
  }

  /** One request from the property inspector. Never rejects. */
  handle(msg: GitlabRequest): Promise<void> {
    return this.#enqueue(`gitlab ${msg.type}`, () => this.#handle(msg));
  }

  /**
   * Republishes whenever the hub's GitLab part changes (user, expiry, project errors). While
   * GitLab is off nothing runs: switching it on or off publishes by itself.
   */
  watch(): () => void {
    return this.#d.hub.hub.onChange(() => {
      if (!this.#settings?.enabled) return;
      try {
        const view = this.#view();
        if (JSON.stringify(view) !== this.#lastPublished) this.#publish(view);
      } catch {
        this.#d.log("gitlab view not built");
      }
    });
  }

  #enqueue(what: string, fn: () => Promise<void>): Promise<void> {
    const run = this.#queue.then(fn).catch(() => {
      // only fixed words: an error could quote a request
      this.#d.log(`${what} failed`);
    });
    this.#queue = run;
    return run;
  }

  async #apply(given: GitlabSettings): Promise<void> {
    const prev = this.#settings;
    let s = given;
    this.#settings = s;
    if (prev !== null && prev.origin !== s.origin) {
      // the token, the project IDs and the units all belong to the old address (spec §8)
      if (prev.enabled) this.#d.hub.setGitlab(null);
      this.#token = null;
      this.#notSaved = false;
      await this.#clearFile();
      this.#known.clear();
      if (s.projects.length > 0) {
        s = { ...s, projects: [] };
        this.#settings = s;
        await this.#write(s);
      }
      await this.#dropUnits(s.origin);
      this.#d.log("gitlab address changed: token, projects and units discarded");
    }
    if (!s.enabled) {
      this.#token = null;
      if (prev === null || prev.enabled) {
        this.#d.hub.setGitlab(null);
        this.#d.log("gitlab: off");
      }
      this.#publish();
      return;
    }
    if (prev?.enabled && sameSettings(prev, s)) {
      this.#publish();
      return;
    }
    if (this.#token === null) this.#token = await this.#load(s.origin);
    this.#start();
    this.#publish();
  }

  async #handle(msg: GitlabRequest): Promise<void> {
    switch (msg.type) {
      case "refresh":
        this.#message = null;
        break;
      case "token":
        await this.#saveToken(msg.token);
        break;
      case "remove-token":
        await this.#removeToken();
        break;
      case "add-project":
        await this.#addProject(msg.path);
        break;
      case "remove-project":
        await this.#removeProject(msg.id);
        break;
    }
    this.#publish();
  }

  async #saveToken(entered: string): Promise<void> {
    const s = this.#settings;
    const token = entered.trim();
    if (s === null || token === "" || /\s/.test(token)) {
      this.#message = { ok: false, text: NOT_SAVED };
      this.#d.log("gitlab token: refused");
      return;
    }
    const result = await this.#d.tokens.save(s.origin, token);
    if (result === "saved") {
      this.#notSaved = false;
      this.#message = { ok: true, text: "Token saved" };
      // off: nothing is kept; the next switch-on reads it from the file
      this.#token = s.enabled ? token : null;
    } else {
      // GitLab stays down: no old token keeps polling after a failed save (spec §8)
      this.#notSaved = true;
      this.#token = null;
      this.#message = { ok: false, text: NOT_SAVED };
      await this.#clearFile();
    }
    if (s.enabled) this.#start();
  }

  async #removeToken(): Promise<void> {
    this.#token = null;
    this.#notSaved = false;
    await this.#clearFile();
    const s = this.#settings;
    if (s !== null) {
      const off = { ...s, enabled: false };
      await this.#write(off);
      await this.#apply(off);
    } else {
      this.#d.hub.setGitlab(null);
    }
    this.#message = { ok: true, text: "Token removed" };
    this.#d.log("gitlab token: removed, gitlab off");
  }

  async #addProject(entered: string): Promise<void> {
    const s = this.#settings;
    const path = entered.trim();
    if (s === null || !s.enabled || this.#token === null) {
      this.#message = { ok: false, text: "Set a token first" };
      return;
    }
    if (path === "") {
      this.#message = { ok: false, text: "Enter a project" };
      return;
    }
    if (s.projects.length >= GITLAB_PANEL_MAX_PROJECTS) {
      this.#message = { ok: false, text: `At most ${GITLAB_PANEL_MAX_PROJECTS} projects` };
      return;
    }
    const idOrPath = /^[1-9][0-9]{0,15}$/.test(path) ? Number(path) : path;
    let r: Awaited<ReturnType<GitlabClient["project"]>>;
    try {
      r = await this.#d.client(s.origin, this.#token).project(idOrPath);
    } catch {
      r = { kind: "error", message: "failed" };
    }
    if (r.kind !== "ok") {
      this.#message = { ok: false, text: projectFailure(r.kind) };
      this.#d.log("gitlab project: not added");
      return;
    }
    const info = r.value;
    this.#known.set(info.id, info);
    if (s.projects.includes(info.id)) {
      this.#message = { ok: false, text: "Already added" };
      return;
    }
    const next = { ...s, projects: [...s.projects, info.id] };
    await this.#write(next);
    await this.#apply(next);
    this.#message = { ok: true, text: `Added ${info.name}` };
    this.#d.log("gitlab project: added");
  }

  async #removeProject(id: number): Promise<void> {
    const s = this.#settings;
    if (s === null || !s.projects.includes(id)) return;
    const next = { ...s, projects: s.projects.filter((p) => p !== id) };
    await this.#write(next);
    await this.#apply(next);
    this.#message = { ok: true, text: "Project removed" };
    this.#d.log("gitlab project: removed");
  }

  /** Hands the current settings and token to the hub; without a token GitLab is on and down. */
  #start(): void {
    const s = this.#settings;
    if (s === null || !s.enabled) return;
    if (this.#token !== null) {
      this.#d.hub.setGitlab({
        origin: s.origin,
        token: this.#token,
        projects: s.projects,
        storage: this.#d.storage,
      });
      this.#d.log(`gitlab: on, ${s.projects.length} projects`);
      return;
    }
    this.#d.hub.setGitlab(null);
    this.#d.hub.hub.ingestGitlab(EMPTY_VIEW, this.#now());
    this.#d.hub.hub.markError(GITLAB_SOURCE, GITLAB_NO_TOKEN);
    this.#d.log("gitlab: on, no token");
  }

  async #load(origin: string): Promise<string | null> {
    try {
      return await this.#d.tokens.load(origin);
    } catch {
      this.#d.log("gitlab token: unreadable");
      return null;
    }
  }

  async #clearFile(): Promise<void> {
    try {
      await this.#d.tokens.clear();
    } catch {
      this.#d.log("gitlab token: not removed");
    }
  }

  async #dropUnits(origin: string): Promise<void> {
    try {
      await this.#d.storage.save(emptyPipelineMemory(origin));
    } catch {
      this.#d.log("gitlab units not dropped");
    }
  }

  async #write(s: GitlabSettings): Promise<void> {
    try {
      await this.#d.writeSettings(s);
    } catch {
      this.#d.log("gitlab settings not saved");
    }
  }

  #view(): GitlabPanelView {
    const s = this.#settings;
    const state = this.#d.hub.hub.state(this.#now());
    const gitlab = state.gitlab;
    const error = state.sources[GITLAB_SOURCE]?.error ?? null;
    let token: GitlabPanelView["token"] = "none";
    if (this.#notSaved) token = "not_saved";
    else if (s?.enabled && this.#token !== null)
      token = error === GITLAB_TOKEN_REJECTED ? "rejected" : "ok";
    return {
      enabled: s?.enabled ?? false,
      origin: s?.origin ?? "",
      token,
      user: gitlab?.user ?? null,
      tokenExpiresAt: gitlab?.tokenExpiresAt ?? null,
      projects: (s?.projects ?? []).map((id) => {
        const known = this.#known.get(id);
        const seen = gitlab?.projects.find((p) => p.id === id);
        return {
          id,
          name: known?.name ?? seen?.name ?? String(id),
          defaultBranch: known?.defaultBranch ?? seen?.defaultBranch ?? "",
          error: seen?.error ?? null,
        };
      }),
      message: this.#message,
      error: s?.enabled ? error : null,
    };
  }

  #publish(view: GitlabPanelView = this.#view()): void {
    this.#lastPublished = JSON.stringify(view);
    try {
      this.#d.publish(view);
    } catch {
      this.#d.log("gitlab view not sent");
    }
  }
}
