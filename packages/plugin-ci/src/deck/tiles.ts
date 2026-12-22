import { breathLevel, breathStepStart } from "@vibetribe/deck";
import {
  GITLAB_NOT_FOUND,
  GITLAB_STALE_MS,
  gitlabHealth,
  gitlabNeedsToken,
  type PipelinesState,
  type UnitView,
} from "@vibetribe/pipelines";
import {
  type BackTile,
  clockParts,
  type EmptyTile,
  formatClock,
  waitSeconds,
} from "@vibetribe/render";
import type { PipelineFamilyTile, PipelinesTile, PipelineTile } from "@vibetribe/render/pipelines";

export type CiState = PipelinesState & { hasToken: boolean };

export interface CiTileContext {
  breathes: boolean;
  timeZone?: string;
}

const SET_TOKEN = "Set token";

export function pipelinesBlocked(s: CiState): boolean {
  return !s.hasToken || gitlabNeedsToken(s.view, s.record);
}

function unitLevel(unit: UnitView, s: CiState, ctx: CiTileContext): number | null {
  if (unit.state !== "failed" || unit.seen) return null;
  return ctx.breathes ? breathLevel(s.now, unit.since) : 1;
}

export function liveTile(back: boolean, s: CiState, ctx: CiTileContext): PipelinesTile | BackTile {
  const health = gitlabHealth(s.view, s.record, s.now);
  const framed = health === null ? {} : { health };
  if (back) return { kind: "back", ...framed };
  const base: PipelinesTile = { kind: "pipelines", top: null, others: [], overflow: 0, ...framed };
  if (pipelinesBlocked(s)) return { ...base, note: SET_TOKEN };
  const units = s.view?.units ?? [];
  const top = units[0];
  if (!top) return base;
  const level = unitLevel(top, s, ctx);
  return {
    ...base,
    top: { state: top.state, ...(level === null ? {} : { level }) },
    others: units.slice(1, 6).map((u) => u.state),
    overflow: Math.max(0, units.length - 6),
  };
}

const blockedPipeline: PipelineTile = {
  kind: "pipeline",
  project: "",
  label: "",
  own: false,
  schedule: false,
  state: "canceled",
  fixRunning: false,
  note: SET_TOKEN,
};

/** A breathing key's clock moves only with its breath, so it never costs an extra frame. */
export function pipelineTile(
  unit: UnitView | null,
  s: CiState,
  ctx: CiTileContext,
): PipelineTile | EmptyTile {
  if (pipelinesBlocked(s)) return blockedPipeline;
  if (!unit) return { kind: "empty" };
  const level = unitLevel(unit, s, ctx);
  const clockAt = ctx.breathes && level !== null ? breathStepStart(s.now, unit.since) : s.now;
  const project = s.view?.projects.find((p) => p.id === unit.projectId);
  const lastAt = project?.lastAt ?? s.record.lastAt;
  let note: string | null = null;
  if (project?.error === GITLAB_NOT_FOUND) note = "Not found";
  else if (lastAt !== null && s.now - lastAt > GITLAB_STALE_MS)
    note = `As of ${formatClock(lastAt, ctx.timeZone)}`;
  return {
    kind: "pipeline",
    project: unit.projectName,
    label: unit.label,
    own: unit.own,
    schedule: unit.schedule,
    state: unit.state,
    fixRunning: unit.fixRunning,
    since: clockParts(waitSeconds(unit.since, clockAt)).join(" "),
    ...(level === null ? {} : { level }),
    note,
  };
}

/** Leaves out clock and breath step: only a change of the rest is a state frame. */
export function contentSignature(tile: PipelineFamilyTile): string {
  const copy: Record<string, unknown> = { ...tile };
  if (tile.kind === "pipelines" && tile.top)
    copy.top = { state: tile.top.state, unseen: tile.top.level !== undefined };
  else if (tile.kind === "pipeline") {
    delete copy.since;
    delete copy.level;
    copy.unseen = tile.level !== undefined;
  }
  return JSON.stringify(copy);
}
