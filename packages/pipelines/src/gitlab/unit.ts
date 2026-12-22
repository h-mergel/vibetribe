import type { PipelineInfo, PipelineStatus } from "./types";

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
export interface Snap {
  id: number;
  status: PipelineStatus;
  webUrl: string;
  /** When this pipeline entered its current status. */
  since: number;
  /** finishedAt, or updatedAt while it has none. */
  doneAt: number;
}

/** The oldest unrepaired failed pipeline of a unit. */
export interface Red {
  id: number;
  webUrl: string;
  /** finishedAt (or updatedAt) when it last entered `failed`; part of the seen key. */
  failedAt: number;
  /** It left `failed` again: a retry of its jobs runs. */
  retrying: boolean;
}

export interface Unit extends UnitKey {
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

const failedAtOf = (p: PipelineInfo): number => p.finishedAt ?? p.updatedAt;
export const seenKeyOf = (r: Red): string => `${r.id}:${r.failedAt}`;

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

export function createUnit(key: UnitKey, p: PipelineInfo, main: boolean, own: boolean): Unit {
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
  applyPipeline(u, p);
  return u;
}

/**
 * One pipeline update. Pipelines may finish out of ID order, so repair, replacement and
 * display compare against the red target and the newest settled pipeline, not the newest one.
 */
export function applyPipeline(u: Unit, p: PipelineInfo): void {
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
  } else if (p.status === "failed" && p.id >= (u.red?.id ?? u.greenId ?? -1)) {
    // A newer failure than the target replaces it; without red, one newer than the last
    // green or that green itself, which can run again (a manual job) and fail.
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

/** Forgets a pipeline deleted in GitLab; false when the unit knows no other one. */
export function forgetPipeline(u: Unit, id: number): boolean {
  if (u.red?.id === id) u.red = null;
  if (u.done?.id === id) u.done = null;
  if (u.latest.id !== id) return true;
  const rest = u.done ?? (u.red && snapOfRed(u.red));
  if (rest) u.latest = rest;
  return rest !== null;
}

const snapOfRed = (r: Red): Snap => ({
  id: r.id,
  status: r.retrying ? "running" : "failed",
  webUrl: r.webUrl,
  since: r.failedAt,
  doneAt: r.failedAt,
});

/**
 * What a unit that is not red shows: the newest settled pipeline, or a newer running one. A
 * manual pipeline stays until a newer one settles.
 */
export function shownOf(u: Unit): Snap {
  const d = u.done;
  if (!d) return u.latest;
  const newerRuns = u.latest.status === "running" && u.latest.id > d.id;
  return newerRuns && d.status !== "manual" ? u.latest : d;
}

/** Urgency tiers (spec §5): failed unseen, failed seen, manual, running, success, canceled. */
export function tier(v: UnitView): number {
  if (v.state === "failed") return v.seen ? 1 : 0;
  return { manual: 2, running: 3, success: 4, canceled: 5 }[v.state];
}
