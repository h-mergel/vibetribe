import { isFiniteNumber, isObj } from "@vibetribe/infra";
import type { PipelineStatus } from "./types";
import type { Red, Snap, Unit } from "./unit";

const STATUSES: ReadonlySet<string> = new Set([
  "failed",
  "manual",
  "running",
  "success",
  "canceled",
]);

export interface PipelineMemory {
  units: Unit[];
  ended: { id: string; pipelineId: number; at: number | null }[];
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
      ended.push({ id: e.id, pipelineId: e.pipelineId, at: isFiniteNumber(e.at) ? e.at : null });
    }
  }
  return { units, ended };
}

export function serializeMemory(origin: string, m: PipelineMemory): string {
  return JSON.stringify({ v: 1, origin, units: m.units, ended: m.ended });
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
