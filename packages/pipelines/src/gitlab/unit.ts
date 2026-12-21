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

export const failedAtOf = (p: PipelineInfo): number => p.finishedAt ?? p.updatedAt;
export const seenKeyOf = (r: Red): string => `${r.id}:${r.failedAt}`;

/** The snapshot of `p`, keeping the start time while the pipeline stays in the same status. */
export function snapOf(p: PipelineInfo, prev: Snap | null): Snap {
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
export function tier(v: UnitView): number {
  if (v.state === "failed") return v.seen ? 1 : 0;
  return { manual: 2, running: 3, success: 4, canceled: 5 }[v.state];
}
