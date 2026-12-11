import { INVALID_RESPONSE, UNEXPECTED_RESPONSE } from "../oauth";
import { GITLAB_TLS_ERROR, type GitlabClient } from "./api";
import { PipelineStore, type UnitView } from "./store";
import type { GitlabResult, PipelineInfo, ProjectInfo } from "./types";

/** Health source name of the GitLab pipelines. */
export const GITLAB_SOURCE = "gitlab";
/** Pace while a pipeline runs or a red one is retried (spec §7). */
export const GITLAB_FAST_MS = 30_000;
/** Pace otherwise. */
export const GITLAB_SLOW_MS = 180_000;
/** Longest pause after 429, 5xx or network errors; a longer Retry-After is honoured. */
export const GITLAB_MAX_BACKOFF_MS = 600_000;
/** Total limit of one pass; calls still waiting then are skipped. */
export const GITLAB_PASS_MS = 20_000;
/** Calls at once within one pass. */
export const GITLAB_CONCURRENCY = 4;
/** Configured projects beyond this are ignored. */
export const GITLAB_MAX_PROJECTS = 20;
/** After a rejected token only `GET /user` runs, this often. */
export const GITLAB_AUTH_RETRY_MS = 600_000;
/** Own pipelines are listed with `updated_after = now − this`. */
export const OWN_WINDOW_MS = 86_400_000;
/** A press refreshes its unit at most this often. */
const REFRESH_EVERY_MS = 30_000;
/** How long a press waits for the failed job before opening the pipeline. */
const JOB_LOOKUP_MS = 2_000;

export interface GitlabView {
  user: string | null;
  tokenExpiresAt: number | null;
  units: UnitView[];
  /**  once GitLab has named the project */
  projects: { id: number; name: string; defaultBranch?: string; error: string | null }[];
}

/** Narrow port of the hub; the runtime adapts `Hub` to it. */
export interface GitlabSink {
  gitlab(view: GitlabView): void;
  markOk(source: string, at: number): void;
  markError(source: string, message: string): void;
}

export interface GitlabStorePorts {
  load(): Promise<string | null>;
  save(text: string): Promise<void>;
}

/** Messages the client produces; anything else is replaced so no URL or token reaches a log. */
const SAFE_MESSAGES: ReadonlySet<string> = new Set([
  "timeout",
  "network error",
  GITLAB_TLS_ERROR,
  INVALID_RESPONSE,
  UNEXPECTED_RESPONSE,
]);
const safeMessage = (m: string): string =>
  SAFE_MESSAGES.has(m) || /^HTTP \d{3}$/.test(m) ? m : "request failed";

/** Error of a configured project that GitLab does not know (the pipeline key shows it). */
export const GITLAB_NOT_FOUND = "Not found";
const NO_ACCESS = "No access";
/** Source error after a 401/403 on `/user`: the pipeline keys ask for a new token. */
export const GITLAB_TOKEN_REJECTED = "token rejected";
/** Source error while GitLab is on without a stored token (set by the composition). */
export const GITLAB_NO_TOKEN = "no token";

/**
 * List items name no user (only `GET /projects/:id/pipelines/:id` does); the `username=` query
 * already filtered them, so every item of the own list is the user's.
 */
const asOwn = (list: PipelineInfo[], me: string): PipelineInfo[] =>
  list.map((p) => ({ ...p, username: me }));

/** The error a project shows for a failed call, or null for a call that went through. */
function projectError(r: GitlabResult<unknown>): string | null {
  switch (r.kind) {
    case "ok":
      return null;
    case "not_found":
      return GITLAB_NOT_FOUND;
    case "unauthorized":
      return NO_ACCESS;
    case "rate_limited":
      return "rate limited";
    case "error":
      return safeMessage(r.message);
  }
}

/**
 * One pass: at most GITLAB_CONCURRENCY calls at once and a total limit of GITLAB_PASS_MS. Calls
 * still waiting at the deadline are skipped; calls in flight then are given up (each is bounded
 * by the client's own 10 s timeout). 429 and other errors are collected for the backoff.
 */
class Pass {
  readonly #waiting: ((slot: boolean) => void)[] = [];
  readonly #deadline: Promise<null>;
  readonly #timer: ReturnType<typeof setTimeout>;
  #active = 0;
  #expired = false;
  skipped = 0;
  /** A call answered 401/403: one project's, or the token was revoked; `/user` tells them apart. */
  unauthorized = false;
  failure: { message: string; retryAfterMs: number | null } | null = null;

  constructor() {
    let fire!: () => void;
    this.#deadline = new Promise((r) => {
      fire = () => r(null);
    });
    this.#timer = setTimeout(() => {
      this.#expire();
      fire();
    }, GITLAB_PASS_MS);
  }

  get expired(): boolean {
    return this.#expired;
  }

  #expire(): void {
    this.#expired = true;
    for (const w of this.#waiting.splice(0)) w(false);
  }

  close(): void {
    clearTimeout(this.#timer);
    this.#expire();
  }

  /** A free slot; a waiting call inherits the slot of the one that ends, so the limit holds. */
  async #acquire(): Promise<boolean> {
    if (this.#expired) return false;
    if (this.#active < GITLAB_CONCURRENCY) {
      this.#active++;
      return true;
    }
    return new Promise((r) => this.#waiting.push(r));
  }

  #release(): void {
    const next = this.#waiting.shift();
    if (next) next(true);
    else this.#active--;
  }

  /** The call's result, or null when it was skipped at the deadline. */
  async run<T>(fn: () => Promise<GitlabResult<T>>): Promise<GitlabResult<T> | null> {
    if (!(await this.#acquire())) {
      this.skipped++;
      return null;
    }
    let r: GitlabResult<T> | null;
    try {
      r = await Promise.race([
        fn().catch((): GitlabResult<T> => ({ kind: "error", message: "request failed" })),
        this.#deadline,
      ]);
    } finally {
      this.#release();
    }
    if (r === null) {
      this.skipped++;
      return null;
    }
    if (r.kind === "rate_limited") {
      this.#fail("rate limited", r.retryAfterMs);
    } else if (r.kind === "error") {
      this.#fail(safeMessage(r.message), null);
    } else if (r.kind === "unauthorized") {
      this.unauthorized = true;
    }
    return r;
  }

  #fail(message: string, retryAfterMs: number | null): void {
    const before = this.failure?.retryAfterMs ?? null;
    const after = retryAfterMs === null ? before : Math.max(before ?? 0, retryAfterMs);
    this.failure = { message: this.failure?.message ?? message, retryAfterMs: after };
  }
}

/** A configured project: resolved once, or failed for good (404, no access), or still pending. */
type ProjectSlot =
  | { cfg: number | string; kind: "resolved"; info: ProjectInfo; error: string | null }
  | { cfg: number | string; kind: "failed"; error: string }
  | { cfg: number | string; kind: "pending"; error: string | null };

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
    projects: (number | string)[];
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
    this.#store ??= PipelineStore.fromJSON(text, this.#log, this.#origin);
    return this.#store;
  }

  /** One pass; returns the delay until the next. Endpoint failures never throw. */
  async poll(now: number): Promise<number> {
    const store = await this.#ensureStore();
    const pass = new Pass();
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
      if (me !== null) await this.#pass(store, pass, me, now);
    } finally {
      pass.close();
      this.#passRunning = false;
    }
    if (pass.unauthorized && !this.#rejected && this.#me !== null) {
      // a token revoked mid-session answers 401 everywhere; /user rejects it too
      const u = await this.#client.user().catch(() => null);
      if (u?.kind === "unauthorized") {
        await this.#save(store);
        return this.#reject(now);
      }
      if (u?.kind === "ok") {
        this.#me = u.value.username;
        this.#tokenExpiresAt = u.value.tokenExpiresAt;
      }
    }
    if (pass.skipped > 0) {
      this.#log(`gitlab: pass deadline hit, ${pass.skipped} calls skipped`);
    }
    if (pass.failure === null && this.#me === null) {
      // nothing failed and nothing answered: only a skipped /user gets here
      pass.failure = { message: "request failed", retryAfterMs: null };
    }
    await this.#save(store);
    this.#publish(now);
    const base = store.wantsFast() ? GITLAB_FAST_MS : GITLAB_SLOW_MS;
    if (pass.failure === null) {
      this.#backoff = null;
      this.#sink.markOk(GITLAB_SOURCE, now);
      return base;
    }
    this.#backoff = Math.min((this.#backoff ?? base) * 2, GITLAB_MAX_BACKOFF_MS);
    const delay = Math.max(this.#backoff, pass.failure.retryAfterMs ?? 0);
    this.#sink.markError(GITLAB_SOURCE, pass.failure.message);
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
    this.#sink.markError(GITLAB_SOURCE, GITLAB_TOKEN_REJECTED);
    this.#log(`gitlab: ${GITLAB_TOKEN_REJECTED}; next try in ${GITLAB_AUTH_RETRY_MS / 1000} s`);
    return GITLAB_AUTH_RETRY_MS;
  }

  async #pass(store: PipelineStore, pass: Pass, me: string, now: number): Promise<void> {
    await this.#resolveProjects(store, pass);
    const key = (projectId: number, pipelineId: number) => `${projectId}:${pipelineId}`;
    // pipelines some list of this pass answered for
    const listed = new Set<string>();
    const ingest = (projectId: number, list: PipelineInfo[]) => {
      for (const p of list) listed.add(key(p.projectId, p.id));
      store.ingest(projectId, list, { me, now });
    };

    // projects whose own request (the main pipeline list) went through in this pass
    const reachable = new Set<number>();
    const resolved = this.#slots.flatMap((s) => (s.kind === "resolved" ? [s] : []));
    await Promise.all(
      resolved.map(async (slot) => {
        const { id, defaultBranch } = slot.info;
        const main = async () => {
          const r = await pass.run(() =>
            this.#client.pipelines(id, { ref: defaultBranch, perPage: 5 }),
          );
          if (r === null) return;
          slot.error = projectError(r);
          if (r.kind !== "ok") return;
          reachable.add(id);
          ingest(id, r.value);
          // a busy branch can push the repair out of the latest five; the newest success of
          // the branch may belong to the other unit, so each red unit asks for its own sources
          const sources = new Set(
            store
              .views(now)
              .filter((v) => v.projectId === id && v.main && v.state === "failed")
              .flatMap((v) => (v.schedule ? ["schedule"] : ["push", "web"])),
          );
          await Promise.all(
            [...sources].map(async (source) => {
              const s = await pass.run(() =>
                this.#client.pipelines(id, {
                  ref: defaultBranch,
                  status: "success",
                  source,
                  perPage: 1,
                }),
              );
              if (s?.kind === "ok") ingest(id, s.value);
            }),
          );
        };
        const own = async () => {
          const r = await pass.run(() =>
            this.#client.pipelines(id, {
              username: me,
              updatedAfter: now - OWN_WINDOW_MS,
              perPage: 20,
            }),
          );
          if (r?.kind === "ok") ingest(id, asOwn(r.value, me));
        };
        await Promise.all([main(), own()]);
      }),
    );

    // remembered reds may be outside every list, and so may a running pipeline of a busy branch
    const reds = store.redsToRefresh();
    const redKeys = new Set(reds.map((r) => key(r.projectId, r.pipelineId)));
    const running = store.runningToRefresh().filter((r) => {
      const k = key(r.projectId, r.pipelineId);
      return !listed.has(k) && !redKeys.has(k);
    });
    await Promise.all(
      [...reds, ...running].map(async ({ projectId, pipelineId }) => {
        const r = await pass.run(() => this.#client.pipeline(projectId, pipelineId));
        if (r?.kind === "ok") ingest(projectId, [r.value]);
      }),
    );

    let leftOpen = 0;
    await Promise.all(
      store.checksDue(now).map(async (c) => {
        const r = await pass.run(() =>
          c.branch !== null
            ? this.#client.branchExists(c.projectId, c.branch)
            : this.#client.mergeRequestOpen(c.projectId, c.mr as number),
        );
        if (r?.kind !== "ok") return;
        store.noteChecked(c.unitId, now);
        if (r.value) return;
        // a 404 also comes back when the token lost the project: end only if the project answered
        if (!reachable.has(c.projectId)) {
          leftOpen++;
          return;
        }
        if (c.branch === null) {
          store.endUnit(c.unitId);
          return;
        }
        // lists name a tag pipeline's ref like a branch: a release tag is no deleted branch
        const branch = c.branch;
        const t = await pass.run(() => this.#client.tagExists(c.projectId, branch));
        if (t?.kind !== "ok") leftOpen++;
        else if (t.value) store.markTag(c.unitId);
        else store.endUnit(c.unitId);
      }),
    );
    if (leftOpen > 0) {
      this.#log(`gitlab: ${leftOpen} end checks left open, project not reachable`);
    }

    // pruning drops units of projects the store does not know; wait until all are settled
    if (!this.#slots.some((s) => s.kind === "pending")) store.prune(now);
  }

  /** Resolves configured projects once; 404 and no access are final, other failures retried. */
  async #resolveProjects(store: PipelineStore, pass: Pass): Promise<void> {
    const pending = this.#slots.filter((s) => s.kind === "pending");
    if (pending.length === 0) return;
    let changed = false;
    await Promise.all(
      pending.map(async (slot) => {
        const r = await pass.run(() => this.#client.project(slot.cfg));
        if (r === null) return;
        const i = this.#slots.indexOf(slot);
        if (r.kind === "ok") {
          this.#slots[i] = { cfg: slot.cfg, kind: "resolved", info: r.value, error: null };
          changed = true;
        } else if (r.kind === "not_found" || r.kind === "unauthorized") {
          this.#slots[i] = { cfg: slot.cfg, kind: "failed", error: projectError(r) as string };
        } else {
          slot.error = projectError(r);
        }
      }),
    );
    if (changed) {
      store.setProjects(this.#slots.flatMap((s) => (s.kind === "resolved" ? [s.info] : [])));
    }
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
      projects: this.#slots.map((s) =>
        s.kind === "resolved"
          ? {
              id: s.info.id,
              name: s.info.name,
              defaultBranch: s.info.defaultBranch,
              error: s.error,
            }
          : {
              id: typeof s.cfg === "number" ? s.cfg : 0,
              name: String(s.cfg),
              error: s.error,
            },
      ),
    });
  }
}
