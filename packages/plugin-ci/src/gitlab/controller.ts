import { emptyPipelineMemory, type ProjectInfo } from "@vibetribe/pipelines";
import type { GitlabControllerDeps } from "./controller-deps";
import {
  addRefusal,
  type GitlabPanelView,
  type GitlabRequest,
  panelView,
  projectFailure,
} from "./panel";
import { lookUpProject } from "./project-lookup";
import { type GitlabSettings, sameSettings } from "./settings";
import { TokenReader } from "./token-reader";

const NOT_SAVED = "Token not saved";

/**
 * GitLab's token and projects. GitLab polls while a token is stored for the configured origin;
 * without one nothing polls and nothing reaches the network. The token is read once per setup,
 * again only while it is unreadable, and only held in memory; log lines and the panel view never
 * carry it. Every request runs after the previous one, so two clicks never interleave.
 */
export class GitlabController {
  readonly #d: GitlabControllerDeps;
  readonly #now: () => number;
  readonly #reader: TokenReader;
  #settings: GitlabSettings | null = null;
  /** Non-null exactly while `pipelines` polls with it. */
  #token: string | null = null;
  #notSaved = false;
  /** Set when a remove failed: the surviving token is not read again until a new one is saved. */
  #keepStopped = false;
  #polling: boolean | null = null;
  #message: GitlabPanelView["message"] = null;
  /** projects as GitLab named them when they were added */
  readonly #known = new Map<number, ProjectInfo>();
  #queue: Promise<void> = Promise.resolve();
  #lastPublished = "";

  constructor(d: GitlabControllerDeps) {
    this.#d = d;
    this.#now = d.now ?? Date.now;
    const onRetry = () => void this.#enqueue("gitlab token", () => this.#readAgain());
    this.#reader = new TokenReader({ tokens: d.tokens, later: d.later, onRetry, log: d.log });
  }

  /** Reads no token again on its own; call when the plugin stops. */
  stop(): void {
    this.#reader.stop();
  }

  /** Whether polling runs with a stored token; false until the settings were applied. */
  hasToken(): boolean {
    return this.#token !== null;
  }

  /** Applies the saved settings; the same settings again only republish. Never rejects. */
  apply(s: GitlabSettings): Promise<void> {
    return this.#enqueue("gitlab settings", () => this.#apply(s));
  }

  /** One request from the property inspector. Never rejects. */
  handle(msg: GitlabRequest): Promise<void> {
    return this.#enqueue(`gitlab ${msg.type}`, () => this.#handle(msg));
  }

  /** Republishes whenever GitLab's state changes (user, expiry, project errors). */
  watch(): () => void {
    return this.#d.board.onChange(() => {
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
      // the token, the project IDs and the units all belong to the old address
      this.#token = null;
      this.#stop();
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
    if (prev !== null && sameSettings(prev, s) && this.#token !== null) {
      this.#publish();
      return;
    }
    if (this.#token === null && !this.#keepStopped && !this.#notSaved)
      this.#token = await this.#reader.read(s.origin);
    this.#start();
    this.#publish();
  }

  async #readAgain(): Promise<void> {
    const s = this.#settings;
    if (s === null || this.#token !== null || this.#keepStopped || this.#notSaved) return;
    this.#token = await this.#reader.read(s.origin);
    if (this.#token === null) return;
    this.#start();
    this.#publish();
  }

  async #handle(msg: GitlabRequest): Promise<void> {
    switch (msg.type) {
      case "refresh":
        this.#message = null;
        break;
      case "token":
        await this.#saveToken(msg.token, msg.origin);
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

  async #saveToken(entered: string, origin: string | null): Promise<void> {
    const s = this.#settings;
    const token = entered.trim();
    if (s === null || origin !== s.origin || token === "" || /\s/.test(token)) {
      this.#message = { ok: false, text: NOT_SAVED };
      this.#d.log("gitlab token: refused");
      return;
    }
    const result = await this.#d.tokens.save(s.origin, token);
    if (result === "saved") {
      this.#notSaved = false;
      this.#message = { ok: true, text: "Token saved" };
      this.#token = token;
      this.#keepStopped = false;
    } else {
      // no old token keeps polling after a failed save
      this.#notSaved = true;
      this.#token = null;
      this.#message = { ok: false, text: NOT_SAVED };
      await this.#clearFile();
    }
    this.#start();
  }

  async #removeToken(): Promise<void> {
    this.#token = null;
    this.#notSaved = false;
    this.#stop();
    if (await this.#clearFile()) {
      this.#keepStopped = false;
      this.#message = { ok: true, text: "Token removed" };
      this.#d.log("gitlab token: removed, polling stopped");
    } else {
      this.#keepStopped = true;
      this.#message = { ok: false, text: "Token not removed" };
    }
  }

  async #addProject(entered: string): Promise<void> {
    const s = this.#settings;
    const path = entered.trim();
    const refused = addRefusal(path, s?.projects.length ?? null, this.#token !== null);
    if (refused !== null || s === null || this.#token === null) {
      this.#message = { ok: false, text: refused ?? "Set a token first" };
      return;
    }
    const r = await lookUpProject(this.#d.client, s.origin, this.#token, path);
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

  /** Hands the current settings and token to the poller, or stops it without a token. */
  #start(): void {
    const s = this.#settings;
    if (s === null) return;
    if (this.#token === null) {
      if (this.#polling !== false) this.#d.log("gitlab: not polling");
      this.#stop();
      return;
    }
    this.#polling = true;
    this.#d.pipelines.set({
      origin: s.origin,
      token: this.#token,
      projects: s.projects,
      storage: this.#d.storage,
    });
    this.#d.log(`gitlab: polling, ${s.projects.length} projects`);
  }

  #stop(): void {
    this.#polling = false;
    this.#d.pipelines.set(null);
  }

  async #try<T>(fn: () => Promise<T>, failed: string): Promise<T | undefined> {
    try {
      return await fn();
    } catch {
      this.#d.log(failed);
      return undefined;
    }
  }

  async #clearFile(): Promise<boolean> {
    const done = () => this.#d.tokens.clear().then(() => true);
    return (await this.#try(done, "gitlab token: not removed")) ?? false;
  }

  async #dropUnits(origin: string): Promise<void> {
    await this.#try(
      () => this.#d.storage.save(emptyPipelineMemory(origin)),
      "gitlab units not dropped",
    );
  }

  async #write(s: GitlabSettings): Promise<void> {
    await this.#try(() => this.#d.writeSettings(s), "gitlab settings not saved");
  }

  #view(): GitlabPanelView {
    return panelView({
      settings: this.#settings,
      state: this.#d.board.state(this.#now()),
      hasToken: this.#token !== null,
      notSaved: this.#notSaved,
      known: this.#known,
      message: this.#message,
    });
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
