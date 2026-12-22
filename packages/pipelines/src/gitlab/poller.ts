import { GITLAB_TOKEN_REJECTED } from "../domain/health";
import type { GitlabClient } from "./api";
import {
  asOwn,
  collectPass,
  NO_ACCESS,
  OWN_WINDOW_MS,
  type ProjectSlot,
  type ProjectView,
  projectView,
  withoutNews,
} from "./collect";
import { Pass } from "./pass";
import { PipelineStore } from "./store";
import type { UnitView } from "./unit";

/** Pace while a pipeline runs or a red one is retried (spec §7). */
export const GITLAB_FAST_MS = 30_000;
/** Pace otherwise. */
export const GITLAB_SLOW_MS = 180_000;
/** Longest pause after 429, 5xx or network errors; a longer Retry-After is honoured. */
export const GITLAB_MAX_BACKOFF_MS = 600_000;
/** Configured projects beyond this are ignored. */
export const GITLAB_MAX_PROJECTS = 20;
/** After a rejected token only `GET /user` runs, this often. */
export const GITLAB_AUTH_RETRY_MS = 600_000;
/** A press refreshes its unit at most this often. */
const REFRESH_EVERY_MS = 30_000;
/** How long a press waits for the failed job before opening the pipeline. */
const JOB_LOOKUP_MS = 2_000;

export interface GitlabView {
  user: string | null;
  tokenExpiresAt: number | null;
  units: UnitView[];
  projects: ProjectView[];
}

/** Where the poller publishes the view and the outcome of each pass. */
export interface GitlabSink {
  gitlab(view: GitlabView): void;
  markOk(at: number): void;
  markError(message: string): void;
}

export interface GitlabStorePorts {
  load(): Promise<string | null>;
  save(text: string): Promise<void>;
}

/**
 * Polls GitLab pipelines (spec §7, §10) into a `PipelineStore`; the runtime schedules `poll()`
 * with the returned delay and never runs two passes at once. Log lines hold counts and fixed
 * words only: no project names, refs, URLs or tokens.
 */
export class GitlabPoller {
  readonly #sink: GitlabSink;
  readonly #client: GitlabClient;
  readonly #storage: GitlabStorePorts;
  readonly #log: (l: string) => void;
  /** The clock for the calls that get no `now`: `start()` and `targetUrl()`. */
  readonly #now: () => number;
  /** The GitLab address; the saved memory carries it. */
  readonly #origin: string;
  readonly #slots: ProjectSlot[];
  #store: PipelineStore | null = null;
  #me: string | null = null;
  #tokenExpiresAt: number | null = null;
  #rejected = false;
  /** The doubled delay while failures go on; null while healthy. */
  #backoff: number | null = null;
  #passRunning = false;
  readonly #refreshedAt = new Map<string, number>();
  #saving: Promise<void> = Promise.resolve();

  constructor(p: {
    sink: GitlabSink;
    client: GitlabClient;
    origin: string;
    projects: number[];
    storage: GitlabStorePorts;
    log?: (l: string) => void;
    now?: () => number;
  }) {
    this.#origin = p.origin;
    this.#sink = p.sink;
    this.#client = p.client;
    this.#storage = p.storage;
    this.#log = p.log ?? (() => {});
    this.#now = p.now ?? Date.now;
    this.#slots = p.projects
      .slice(0, GITLAB_MAX_PROJECTS)
      .map((cfg): ProjectSlot => ({ cfg, kind: "pending", error: null }));
    const ignored = p.projects.length - this.#slots.length;
    if (ignored > 0) {
      this.#log(`gitlab: ${ignored} projects ignored, at most ${GITLAB_MAX_PROJECTS}`);
    }
  }

  /** Loads the remembered units and publishes the view. */
  async start(): Promise<void> {
    await this.#ensureStore();
    this.#publish(this.#now());
  }

  async #ensureStore(): Promise<PipelineStore> {
    if (this.#store) return this.#store;
    let text: string | null = null;
    try {
      text = await this.#storage.load();
    } catch {
      text = null;
    }
    if (this.#store) return this.#store;
    this.#store = PipelineStore.fromJSON(text, this.#log, this.#origin);
    this.#store.keepOnly(new Set(this.#slots.map((s) => s.cfg)));
    return this.#store;
  }

  /** One pass; returns the delay until the next. Endpoint failures never throw. */
  async poll(now: number): Promise<number> {
    const store = await this.#ensureStore();
    const pass = new Pass();
    let answered = false;
    this.#passRunning = true;
    try {
      if (this.#me === null || this.#rejected) {
        const r = await pass.run(() => this.#client.user());
        if (r?.kind === "unauthorized") return this.#reject(now);
        if (r?.kind === "ok") {
          this.#rejected = false;
          this.#me = r.value.username;
          this.#tokenExpiresAt = r.value.tokenExpiresAt;
        }
      }
      const me = this.#me;
      if (me !== null)
        answered = await collectPass(
          { client: this.#client, slots: this.#slots, store, pass, log: this.#log },
          me,
          now,
        );
    } finally {
      pass.close();
      this.#passRunning = false;
    }
    if (pass.unauthorized && !this.#rejected && this.#me !== null) {
      // a token revoked mid-session answers 401 everywhere; /user rejects it too
      const u = await this.#client
        .user()
        .catch(() => ({ kind: "error", message: "request failed" }) as const);
      pass.note(u);
      if (u.kind === "unauthorized") {
        await this.#save(store);
        return this.#reject(now);
      }
      if (u.kind === "ok") {
        this.#me = u.value.username;
        this.#tokenExpiresAt = u.value.tokenExpiresAt;
      }
    }
    if (pass.skipped > 0) {
      this.#log(`gitlab: pass deadline hit, ${pass.skipped} calls skipped`);
    }
    if (pass.failure === null && this.#me === null) {
      // nothing failed and nothing answered: only a skipped /user gets here
      pass.failure = {
        message: "request failed",
        retryAfterMs: null,
        rateLimited: false,
        network: false,
      };
    }
    await this.#save(store);
    this.#publish(now);
    const base = store.wantsFast(withoutNews(this.#slots)) ? GITLAB_FAST_MS : GITLAB_SLOW_MS;
    // a failing project shows its own error; only a 429 slows the healthy ones down
    if (pass.failure === null || (answered && !pass.failure.rateLimited)) {
      this.#backoff = null;
      this.#sink.markOk(now);
      return base;
    }
    // a laptop that wakes without Wi-Fi is back within seconds, a failing server is not
    const first = pass.failure.network ? GITLAB_FAST_MS : base * 2;
    this.#backoff = Math.min(
      this.#backoff === null ? first : this.#backoff * 2,
      GITLAB_MAX_BACKOFF_MS,
    );
    const delay = Math.max(this.#backoff, pass.failure.retryAfterMs ?? 0);
    this.#sink.markError(pass.failure.message);
    this.#log(`gitlab: ${pass.failure.message}; next try in ${Math.round(delay / 1000)} s`);
    return delay;
  }

  /** Token rejected: only `/user` runs, every 10 min, until it answers again. */
  #reject(now: number): number {
    this.#rejected = true;
    this.#me = null;
    this.#tokenExpiresAt = null;
    // "No access" may have come from the rejected token, not the project: ask again after recovery
    for (const [i, s] of this.#slots.entries()) {
      if (s.kind === "failed" && s.error === NO_ACCESS) {
        this.#slots[i] = { cfg: s.cfg, kind: "pending", error: null };
      }
    }
    this.#publish(now);
    this.#sink.markError(GITLAB_TOKEN_REJECTED);
    this.#log(`gitlab: ${GITLAB_TOKEN_REJECTED}; next try in ${GITLAB_AUTH_RETRY_MS / 1000} s`);
    return GITLAB_AUTH_RETRY_MS;
  }

  /** Marks a red unit seen, saves and publishes. */
  async seen(unitId: string, now: number): Promise<void> {
    const store = await this.#ensureStore();
    store.markSeen(unitId, now);
    await this.#save(store);
    this.#publish(now);
  }

  /** A press asks its unit again right away, at most every 30 s per unit. */
  async refreshUnit(unitId: string, now: number): Promise<void> {
    const store = await this.#ensureStore();
    const me = this.#me;
    // a running pass publishes soon anyway; no token, no calls
    if (this.#passRunning || this.#rejected || me === null) return;
    const last = this.#refreshedAt.get(unitId);
    if (last !== undefined && now - last < REFRESH_EVERY_MS) return;
    const unit = store.views(now).find((v) => v.id === unitId);
    const slot = this.#slots.find(
      (s): s is Extract<ProjectSlot, { kind: "resolved" }> =>
        s.kind === "resolved" && s.info.id === unit?.projectId,
    );
    if (!unit || !slot) return;
    this.#refreshedAt.set(unitId, now);
    const { id, defaultBranch } = slot.info;
    const [list, target] = await Promise.all([
      unit.main
        ? this.#client.pipelines(id, { ref: defaultBranch, perPage: 5 })
        : this.#client.pipelines(id, {
            username: me,
            updatedAfter: now - OWN_WINDOW_MS,
            perPage: 20,
          }),
      this.#client.pipeline(id, unit.target.pipelineId),
    ]).catch(() => [null, null] as const);
    if (list?.kind === "ok") {
      store.ingest(id, unit.main ? list.value : asOwn(list.value, me), { me, now });
    }
    if (target?.kind === "ok") store.ingest(id, [target.value], { me, now });
    await this.#save(store);
    this.#publish(now);
  }

  /** Where a press goes: the first failed job (if found within 2 s), else the pipeline. */
  async targetUrl(unitId: string): Promise<string | null> {
    const store = await this.#ensureStore();
    const unit = store.views(this.#now()).find((v) => v.id === unitId);
    if (!unit) return null;
    const { projectId, pipelineId, webUrl, failed } = unit.target;
    if (!failed) return webUrl;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((r) => {
      timer = setTimeout(() => r(null), JOB_LOOKUP_MS);
    });
    try {
      const r = await Promise.race([
        this.#client.firstFailedJobUrl(projectId, pipelineId).catch(() => null),
        late,
      ]);
      return r?.kind === "ok" && r.value !== null ? r.value : webUrl;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Saves one after the other, so an older text never overwrites a newer one. */
  async #save(store: PipelineStore): Promise<void> {
    const text = store.toJSON();
    this.#saving = this.#saving.then(() =>
      this.#storage.save(text).catch(() => {
        this.#log("gitlab: could not save pipeline memory");
      }),
    );
    await this.#saving;
  }

  #publish(now: number): void {
    const store = this.#store;
    this.#sink.gitlab({
      user: this.#rejected ? null : this.#me,
      tokenExpiresAt: this.#rejected ? null : this.#tokenExpiresAt,
      units: store ? store.views(now) : [],
      projects: this.#slots.map((s) => projectView(s, store)),
    });
  }
}
