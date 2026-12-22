import { isFiniteNumber, isObj } from "@vibetribe/infra";
import type { PipelineStatus, ProjectInfo } from "./types";
import type { Red, Snap, Unit } from "./unit";

const STATUSES: ReadonlySet<string> = new Set([
  "failed",
  "manual",
  "running",
  "success",
  "canceled",
]);

/** An ended unit: its pipelines up to `pipelineId` do not bring it back. */
export interface Ended {
  pipelineId: number;
  /** The red pipeline it showed, when it had one: older than `pipelineId` if a newer one was canceled. */
  redId: number | null;
  /** null until the next prune when the unit did not end by time */
  at: number | null;
  /** Its branch was deleted or its MR closed: not even a new run of the same pipeline counts. */
  gone: boolean;
}

export interface PipelineMemory {
  units: Unit[];
  ended: ({ id: string } & Ended)[];
  /** When each project last answered without an error. */
  answered: { id: number; at: number }[];
  /** As GitLab last named them, to show their units while the lookup fails. */
  projects: ProjectInfo[];
}

/**
 * Untrusted file content; null, unreadable, another version or another GitLab address gives
 * `null` and one log line.
 */
export function parseMemory(
  text: string | null,
  log: (l: string) => void,
  origin: string,
): PipelineMemory | null {
  if (text === null) {
    log("gitlab: no pipeline memory, starting empty");
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  if (!isObj(raw)) {
    log("gitlab: pipeline memory unreadable, starting empty");
    return null;
  }
  if (raw.v !== 1) {
    log("gitlab: pipeline memory has an unknown version, starting empty");
    return null;
  }
  if (raw.origin !== origin) {
    log("gitlab: pipeline memory is for another address, starting empty");
    return null;
  }
  if (!Array.isArray(raw.units)) {
    log("gitlab: pipeline memory unreadable, starting empty");
    return null;
  }
  const units = raw.units.map(unitOf).filter((u): u is Unit => u !== null);
  const ended: PipelineMemory["ended"] = [];
  for (const e of Array.isArray(raw.ended) ? raw.ended : []) {
    if (isObj(e) && typeof e.id === "string" && isFiniteNumber(e.pipelineId)) {
      ended.push({
        id: e.id,
        pipelineId: e.pipelineId,
        redId: isFiniteNumber(e.redId) ? e.redId : null,
        at: isFiniteNumber(e.at) ? e.at : null,
        // memories saved before the field existed do not say why the unit ended
        gone: e.gone !== false,
      });
    }
  }
  // memories saved before these fields existed have none
  const answered = (Array.isArray(raw.answered) ? raw.answered : []).flatMap((a) =>
    isObj(a) && isFiniteNumber(a.id) && isFiniteNumber(a.at) ? [{ id: a.id, at: a.at }] : [],
  );
  const projects = (Array.isArray(raw.projects) ? raw.projects : []).flatMap((p) => {
    if (!isObj(p)) return [];
    const { id, name, path, defaultBranch } = p;
    return isFiniteNumber(id) &&
      typeof name === "string" &&
      typeof path === "string" &&
      typeof defaultBranch === "string"
      ? [{ id, name, path, defaultBranch }]
      : [];
  });
  return { units, ended, answered, projects };
}

export function serializeMemory(origin: string, m: PipelineMemory): string {
  return JSON.stringify({ v: 1, origin, ...m });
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
