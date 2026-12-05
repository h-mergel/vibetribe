import { isFiniteNumber, isObj } from "@vibetribe/protocol";
import type { PipelineInfo, PipelineStatus, ProjectInfo } from "./types";

/** An own green, manual or canceled unit goes this long after its pipeline ended. */
export const OWN_DONE_KEEP_MS = 3_600_000;
/** An own red unit goes this long after it was seen. */
export const OWN_RED_KEEP_MS = 3 * 24 * 3_600_000;
/** Branch and MR checks of an own red unit, at most this often. */
export const CHECK_EVERY_MS = 10 * 60_000;
/**
 * An ended unit is not re-created from its old pipelines for this long: the own-pipeline window
 * (`updated_after = now − 24 h`) has let them go by then.
 */
const ENDED_KEEP_MS = 24 * 3_600_000;

export type UnitState = "failed" | "manual" | "running" | "success" | "canceled";

export interface UnitKey {
  id: string;
  label: string;
  schedule: boolean;
  mr: number | null;
  branch: string | null;
}

export interface UnitView {
  id: string;
  projectId: number;
  projectName: string;
  label: string;
  main: boolean;
  own: boolean;
  schedule: boolean;
  state: UnitState;
  fixRunning: boolean;
  seen: boolean;
  /** ms epoch: when the displayed state began; for red units the failure time. */
  since: number;
  target: { projectId: number; pipelineId: number; webUrl: string; failed: boolean };
}

const MR_REF = /^refs\/merge-requests\/(\d+)\/(?:head|merge|train)$/;
const HIDDEN_SOURCES: ReadonlySet<string> = new Set(["parent_pipeline", "pipeline"]);

/**
 * The unit (spec §5) a pipeline belongs to; null for child and downstream pipelines and for
 * `refs/tags/` refs. Lists name a tag pipeline's ref bare, like a branch: such a unit is a
 * branch unit until its end check finds the tag (`markTag`). The key does not depend on the project's default branch (the
 * planned second parameter); whether the unit is the main unit is decided by the store.
 */
export function unitKeyOf(p: PipelineInfo, _defaultBranch: string): UnitKey | null {
  if (HIDDEN_SOURCES.has(p.source) || p.ref.startsWith("refs/tags/")) return null;
  const schedule = p.source === "schedule";
  const m = MR_REF.exec(p.ref);
  const mr = m ? Number(m[1]) : null;
  const branch = mr === null ? p.ref : null;
  const id = `${p.projectId}:${mr !== null ? `mr${mr}` : `b:${p.ref}`}${schedule ? ":schedule" : ""}`;
  return { id, label: mr !== null ? `!${mr}` : p.ref, schedule, mr, branch };
}

/** One pipeline as the unit remembers it. */
interface Snap {
  id: number;
  status: PipelineStatus;
  webUrl: string;
  /** When this pipeline entered its current status. */
  since: number;
  /** finishedAt, or updatedAt while it has none. */
  doneAt: number;
}

/** The oldest unrepaired failed pipeline of a unit. */
interface Red {
  id: number;
  webUrl: string;
  /** finishedAt (or updatedAt) when it last entered `failed`; part of the seen key. */
  failedAt: number;
  /** It left `failed` again: a retry of its jobs runs. */
  retrying: boolean;
}

interface Unit extends UnitKey {
  projectId: number;
  main: boolean;
  own: boolean;
  /** The ref turned out to be a tag: no end checks, it goes by time alone. */
  tag: boolean;
  /** The pipeline with the largest ID. */
  latest: Snap;
  /** The settled (not running) pipeline with the largest ID; null while none is settled. */
  done: Snap | null;
  /** The largest ID that ended in `success`: older failures do not turn the unit red. */
  greenId: number | null;
  red: Red | null;
  seenKey: string | null;
  seenAt: number | null;
  checkedAt: number | null;
}

const FINISHED: ReadonlySet<PipelineStatus> = new Set(["failed", "success", "canceled"]);
const STATUSES: ReadonlySet<string> = new Set([
  "failed",
  "manual",
  "running",
  "success",
  "canceled",
]);

const failedAtOf = (p: PipelineInfo): number => p.finishedAt ?? p.updatedAt;
const seenKeyOf = (r: Red): string => `${r.id}:${r.failedAt}`;

/** The snapshot of `p`, keeping the start time while the pipeline stays in the same status. */
function snapOf(p: PipelineInfo, prev: Snap | null): Snap {
  const same = prev !== null && prev.id === p.id && prev.status === p.status;
  const since = same
    ? prev.since
    : FINISHED.has(p.status)
      ? (p.finishedAt ?? p.updatedAt)
      : p.updatedAt;
  return {
    id: p.id,
    status: p.status,
    webUrl: p.webUrl,
    since,
    doneAt: p.finishedAt ?? p.updatedAt,
  };
}

/** Urgency tiers (spec §5): failed unseen, failed seen, manual, running, success, canceled. */
function tier(v: UnitView): number {
  if (v.state === "failed") return v.seen ? 1 : 0;
  return { manual: 2, running: 3, success: 4, canceled: 5 }[v.state];
}

/**
 * Pipeline units with red-until-green, "fix running" and "seen" (spec §5). Pure: no I/O, no
 * timers; time always comes in as a parameter.
 */
export class PipelineStore {
  /** The GitLab address the units belong to; a memory of another address is not loaded. */
  readonly #origin: string;
  /** null until the configured projects are known; units are kept but not shown meanwhile. */
  #projects: Map<number, ProjectInfo> | null = null;
  readonly #units = new Map<string, Unit>();
  /** Ended units: their pipelines up to this ID do not bring them back. `at` is set on the next prune. */
  readonly #ended = new Map<string, { pipelineId: number; at: number | null }>();

  constructor(origin: string) {
    this.#origin = origin;
  }

  setProjects(p: ProjectInfo[]): void {
    this.#projects = new Map(p.map((x) => [x.id, x]));
  }

  ingest(projectId: number, list: PipelineInfo[], o: { me: string; now: number }): void {
    const project = this.#projects?.get(projectId);
    if (!project) return;
    const sorted = list.filter((p) => p.projectId === projectId).sort((a, b) => a.id - b.id);
    for (const p of sorted) {
      const key = unitKeyOf(p, project.defaultBranch);
      if (!key) continue;
      // The default branch, its schedule unit included, is main whoever started the pipeline.
      const main = key.branch === project.defaultBranch;
      const own = !main && p.username === o.me;
      if (!main && !own) continue;
      const ended = this.#ended.get(key.id);
      if (ended && p.id <= ended.pipelineId) continue;
      const unit = this.#units.get(key.id);
      if (unit) this.#apply(unit, p);
      else this.#units.set(key.id, this.#create(key, p, main, own));
    }
  }

  #create(key: UnitKey, p: PipelineInfo, main: boolean, own: boolean): Unit {
    const u: Unit = {
      ...key,
      projectId: p.projectId,
      main,
      own,
      tag: false,
      latest: snapOf(p, null),
      done: null,
      greenId: null,
      red: null,
      seenKey: null,
      seenAt: null,
      checkedAt: null,
    };
    this.#apply(u, p);
    return u;
  }

  /**
   * One pipeline update. Pipelines may finish out of ID order, so repair, replacement and
   * display compare against the red target and the newest settled pipeline, not the newest one.
   */
  #apply(u: Unit, p: PipelineInfo): void {
    if (u.red && p.id === u.red.id) {
      // The red target itself: a retry runs, fails again (new failure time) or repairs it. The
      // failure time changes only on an observed retry: list items and the single fetch carry
      // different time fields, and a seen red must not breathe again because of that.
      if (p.status === "failed") {
        const failedAt = u.red.retrying ? failedAtOf(p) : u.red.failedAt;
        u.red = { ...u.red, webUrl: p.webUrl, failedAt, retrying: false };
      } else if (p.status === "success") {
        u.red = null;
      } else {
        u.red = { ...u.red, retrying: p.status === "running" };
      }
    } else if (p.status === "failed" && p.id > (u.red?.id ?? u.greenId ?? -1)) {
      // A newer failure than the target replaces it; without red, one newer than the last green.
      u.red = { id: p.id, webUrl: p.webUrl, failedAt: failedAtOf(p), retrying: false };
    } else if (p.status === "success" && u.red && p.id > u.red.id) {
      u.red = null;
    }
    if (p.status === "success" && p.id > (u.greenId ?? -1)) u.greenId = p.id;
    if (p.id >= u.latest.id) u.latest = snapOf(p, u.latest);
    if (p.status !== "running") {
      if (!u.done || p.id >= u.done.id) u.done = snapOf(p, u.done);
    } else if (u.done?.id === p.id) {
      u.done = null; // a settled pipeline runs again
    }
  }

  /**
   * What a unit that is not red shows: the newest settled pipeline, or a newer running one. A
   * manual pipeline stays until a newer one settles.
   */
  #shown(u: Unit): Snap {
    const d = u.done;
    if (!d) return u.latest;
    const newerRuns = u.latest.status === "running" && u.latest.id > d.id;
    return newerRuns && d.status !== "manual" ? u.latest : d;
  }

  markSeen(unitId: string, now: number): void {
    const u = this.#units.get(unitId);
    if (!u?.red) return;
    u.seenKey = seenKeyOf(u.red);
    u.seenAt = now;
  }

  /** Branch (and no tag of that name) deleted, MR merged or closed: an own unit goes. Main units never end this way. */
  endUnit(unitId: string): void {
    const u = this.#units.get(unitId);
    if (u?.own) this.#end(u, null);
  }

  /** The branch check missed but a tag of that name exists: stop checking, keep the unit. */
  markTag(unitId: string): void {
    const u = this.#units.get(unitId);
    if (u) u.tag = true;
  }

  #end(u: Unit, now: number | null): void {
    this.#units.delete(u.id);
    this.#ended.set(u.id, { pipelineId: u.latest.id, at: now });
  }

  /** Own units past their time (spec §5). Units that are not own stay while configured. */
  #expired(u: Unit, now: number): boolean {
    if (!u.own) return false;
    if (u.red) {
      const seen = u.seenAt !== null && u.seenKey === seenKeyOf(u.red);
      return seen && now - (u.seenAt as number) >= OWN_RED_KEEP_MS;
    }
    if (u.latest.status === "running") return false;
    return now - this.#shown(u).doneAt >= OWN_DONE_KEEP_MS;
  }

  prune(now: number): void {
    for (const [id, e] of this.#ended) {
      if (e.at === null) e.at = now;
      else if (now - e.at >= ENDED_KEEP_MS) this.#ended.delete(id);
    }
    for (const u of [...this.#units.values()]) {
      if (this.#projects && !this.#projects.has(u.projectId)) this.#units.delete(u.id);
      else if (this.#expired(u, now)) this.#end(u, now);
    }
  }

  /** Units of configured projects that are not past their time. */
  #visible(now: number | null): { u: Unit; project: ProjectInfo }[] {
    const out: { u: Unit; project: ProjectInfo }[] = [];
    for (const u of this.#units.values()) {
      const project = this.#projects?.get(u.projectId);
      if (project && (now === null || !this.#expired(u, now))) out.push({ u, project });
    }
    return out;
  }

  /** In urgency order: tier, then main before own, then the older `since` first. */
  views(now: number): UnitView[] {
    return this.#visible(now)
      .map(({ u, project }) => this.#view(u, project))
      .sort(
        (a, b) =>
          tier(a) - tier(b) ||
          Number(b.main) - Number(a.main) ||
          a.since - b.since ||
          a.id.localeCompare(b.id),
      );
  }

  #view(u: Unit, project: ProjectInfo): UnitView {
    const red = u.red;
    const base = {
      id: u.id,
      projectId: u.projectId,
      projectName: project.name,
      label: u.label,
      main: u.main,
      own: u.own,
      schedule: u.schedule,
    };
    if (red) {
      return {
        ...base,
        state: "failed",
        fixRunning: red.retrying || (u.latest.id > red.id && u.latest.status === "running"),
        seen: u.seenKey === seenKeyOf(red),
        since: red.failedAt,
        target: { projectId: u.projectId, pipelineId: red.id, webUrl: red.webUrl, failed: true },
      };
    }
    const shown = this.#shown(u);
    return {
      ...base,
      state: shown.status,
      fixRunning: false,
      seen: true,
      since: shown.since,
      target: { projectId: u.projectId, pipelineId: shown.id, webUrl: shown.webUrl, failed: false },
    };
  }

  /** Own red units with a branch or MR whose end check is due (at most every 10 min each). */
  checksDue(
    now: number,
  ): { unitId: string; projectId: number; branch: string | null; mr: number | null }[] {
    return this.#visible(now)
      .map(({ u }) => u)
      .filter(
        (u) =>
          u.own &&
          u.red !== null &&
          !u.tag &&
          (u.branch !== null || u.mr !== null) &&
          (u.checkedAt === null || now - u.checkedAt >= CHECK_EVERY_MS),
      )
      .map((u) => ({ unitId: u.id, projectId: u.projectId, branch: u.branch, mr: u.mr }));
  }

  noteChecked(unitId: string, now: number): void {
    const u = this.#units.get(unitId);
    if (u) u.checkedAt = now;
  }

  /** Something runs: a newer pipeline, or a retry of a red one. */
  wantsFast(): boolean {
    return this.#visible(null).some(({ u }) => u.latest.status === "running" || !!u.red?.retrying);
  }

  /** Remembered red pipelines, to fetch directly (they may be outside every list). */
  redsToRefresh(): { projectId: number; pipelineId: number }[] {
    return this.#visible(null).flatMap(({ u }) =>
      u.red ? [{ projectId: u.projectId, pipelineId: u.red.id }] : [],
    );
  }

  /**
   * Running pipelines the units show as their newest, to fetch directly when this pass's lists
   * left them out (a busy branch pushes them out of the latest five).
   */
  runningToRefresh(): { projectId: number; pipelineId: number }[] {
    return this.#visible(null).flatMap(({ u }) =>
      u.latest.status === "running" ? [{ projectId: u.projectId, pipelineId: u.latest.id }] : [],
    );
  }

  toJSON(): string {
    return JSON.stringify({
      v: 1,
      origin: this.#origin,
      units: [...this.#units.values()],
      ended: [...this.#ended].map(([id, e]) => ({ id, ...e })),
    });
  }

  /**
   * Untrusted file content; null, unreadable, another version or another GitLab address gives an
   * empty store and one log line.
   */
  static fromJSON(text: string | null, log: (l: string) => void, origin: string): PipelineStore {
    const store = new PipelineStore(origin);
    if (text === null) {
      log("gitlab: no pipeline memory, starting empty");
      return store;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      raw = null;
    }
    if (!isObj(raw)) {
      log("gitlab: pipeline memory unreadable, starting empty");
      return store;
    }
    if (raw.v !== 1) {
      log("gitlab: pipeline memory has an unknown version, starting empty");
      return store;
    }
    if (raw.origin !== origin) {
      log("gitlab: pipeline memory is for another address, starting empty");
      return store;
    }
    if (!Array.isArray(raw.units)) {
      log("gitlab: pipeline memory unreadable, starting empty");
      return store;
    }
    for (const u of raw.units.map(unitOf)) if (u) store.#units.set(u.id, u);
    for (const e of Array.isArray(raw.ended) ? raw.ended : []) {
      if (isObj(e) && typeof e.id === "string" && isFiniteNumber(e.pipelineId)) {
        store.#ended.set(e.id, {
          pipelineId: e.pipelineId,
          at: isFiniteNumber(e.at) ? e.at : null,
        });
      }
    }
    return store;
  }
}

/** The memory of a store without units, for dropping the units of an old address. */
export function emptyPipelineMemory(origin: string): string {
  return new PipelineStore(origin).toJSON();
}

const numOrNull = (v: unknown): v is number | null => v === null || isFiniteNumber(v);

function snapFrom(v: unknown): Snap | null {
  if (
    !isObj(v) ||
    !isFiniteNumber(v.id) ||
    typeof v.status !== "string" ||
    !STATUSES.has(v.status) ||
    typeof v.webUrl !== "string" ||
    !isFiniteNumber(v.since) ||
    !isFiniteNumber(v.doneAt)
  )
    return null;
  return {
    id: v.id,
    status: v.status as PipelineStatus,
    webUrl: v.webUrl,
    since: v.since,
    doneAt: v.doneAt,
  };
}

function redFrom(v: unknown): Red | null | undefined {
  if (v === null) return null;
  if (
    !isObj(v) ||
    !isFiniteNumber(v.id) ||
    typeof v.webUrl !== "string" ||
    !isFiniteNumber(v.failedAt) ||
    typeof v.retrying !== "boolean"
  )
    return undefined;
  return { id: v.id, webUrl: v.webUrl, failedAt: v.failedAt, retrying: v.retrying };
}

/** A saved unit, or null when it is unreadable (single bad entries are skipped). */
function unitOf(v: unknown): Unit | null {
  if (!isObj(v)) return null;
  const latest = snapFrom(v.latest);
  const done = v.done === null ? null : snapFrom(v.done);
  const red = redFrom(v.red);
  if (
    typeof v.id !== "string" ||
    typeof v.label !== "string" ||
    typeof v.schedule !== "boolean" ||
    !numOrNull(v.mr) ||
    !(v.branch === null || typeof v.branch === "string") ||
    !isFiniteNumber(v.projectId) ||
    typeof v.main !== "boolean" ||
    typeof v.own !== "boolean" ||
    !latest ||
    (v.done !== null && !done) ||
    !numOrNull(v.greenId) ||
    red === undefined ||
    !(v.seenKey === null || typeof v.seenKey === "string") ||
    !numOrNull(v.seenAt) ||
    !numOrNull(v.checkedAt)
  )
    return null;
  return {
    id: v.id,
    label: v.label,
    schedule: v.schedule,
    mr: v.mr,
    branch: v.branch,
    projectId: v.projectId,
    main: v.main,
    own: v.own,
    // memories saved before tags were recognised have no field
    tag: v.tag === true,
    latest,
    done,
    greenId: v.greenId,
    red,
    seenKey: v.seenKey,
    seenAt: v.seenAt,
    checkedAt: v.checkedAt,
  };
}
