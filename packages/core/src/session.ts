import { isAlarm } from "./ranking";
import { jobsOf, type SessionRecord } from "./record";
import type { BackgroundKind, CoreEvent, SessionFileInfo, SessionState, WaitReason } from "./types";

export * from "./record";

const STOP_DEDUPE_MS = 10_000;
/** A scan takes seconds at most; a longer lead over the end of the turn is a clock set back. */
const SCAN_LEAD_MS = 60_000;
const FILE_WAIT_ID = "file";
const THROTTLE_ERRORS = new Set(["rate_limit", "overloaded"]);

export function deriveState(rec: SessionRecord): SessionState {
  if ([...rec.waits.values()].includes("permission")) return "needs_permission";
  if (rec.waits.size > 0) return "needs_input";
  const rest: SessionState = rec.background.size > 0 ? "background" : "idle";
  switch (rec.phase) {
    case "error":
      return "error";
    case "done":
      return rec.episode && !rec.episode.seen ? "done_unseen" : rest;
    case "throttled":
      return "throttled";
    case "working":
      return "working";
    case "idle":
      return rest;
  }
}

export function waitReasonFor(waitingFor: string | null): WaitReason {
  return waitingFor === "permission prompt" || waitingFor === "sandbox request"
    ? "permission"
    : "input";
}

const isWait = (state: SessionState): boolean =>
  state === "needs_permission" || state === "needs_input";

function updateEpisode(rec: SessionRecord, before: SessionState, at: number): void {
  const after = deriveState(rec);
  if (isWait(after) && !isWait(before)) rec.seenAfterWait = rec.episode?.seen ?? false;
  if (isAlarm(after) && after !== before) rec.episode = { since: at, seen: false };
  const back = isWait(before) && (after === "done_unseen" || after === "error");
  if (back && rec.seenAfterWait && rec.episode) rec.episode.seen = true;
}

/** Key for waits without tool_use_id: scoped per agent ("main" = top level) and tool ("?" = unknown). */
const anonWaitKey = (
  agentId: string | null | undefined,
  toolName: string | null | undefined,
): string => `name:${agentId ?? "main"}:${toolName ?? "?"}`;

function sameJobs(a: Map<string, BackgroundKind>, b: Map<string, BackgroundKind>): boolean {
  if (a.size !== b.size) return false;
  for (const [id, kind] of b) if (a.get(id) !== kind) return false;
  return true;
}

/**
 * A finished tool ends only waits of the same agent: its own tool_use_id, anonymous waits for the same tool,
 * and anonymous waits of that agent with unknown tool. The session-file wait belongs to the top-level agent.
 * A parallel subagent's tool_end therefore never clears another agent's open request.
 */
function clearToolWaits(
  rec: SessionRecord,
  toolName: string,
  toolUseId: string | null,
  agentId: string | null,
): void {
  if (toolUseId) rec.waits.delete(toolUseId);
  rec.waits.delete(anonWaitKey(agentId, toolName));
  rec.waits.delete(anonWaitKey(agentId, null));
  if (agentId === null) rec.waits.delete(FILE_WAIT_ID);
}

export function applyEvent(rec: SessionRecord, ev: CoreEvent): void {
  if (ev.type === "seen") {
    if (rec.episode) rec.episode.seen = true;
    rec.seenAt = ev.at;
    return;
  }
  const before = deriveState(rec);
  rec.lastEventAt = ev.at;
  if (ev.instance) rec.instance = ev.instance;
  switch (ev.type) {
    case "session_start":
      if (ev.cwd) rec.cwd = ev.cwd;
      break;
    case "prompt_submit":
      rec.phase = "working";
      rec.waits.clear();
      rec.errorType = null;
      rec.detail = null;
      // automatic turns (background reports, loops) do not count as the user having looked
      if (!ev.auto) {
        if (rec.episode) rec.episode.seen = true;
        rec.lastRealPromptAt = ev.at;
      }
      break;
    case "tool_start":
      // a subagent outside a running turn is a background job
      if (ev.agentId !== null && rec.phase !== "working") break;
      rec.phase = "working";
      rec.errorType = null;
      rec.detail = ev.toolName;
      break;
    case "tool_end": {
      const open = rec.waits.size;
      clearToolWaits(rec, ev.toolName, ev.toolUseId, ev.agentId);
      // whoever answers a subagent looked; a late tool_end of the turn itself may only end a stale file wait
      if (ev.agentId !== null && rec.waits.size < open) rec.seenAfterWait = true;
      break;
    }
    case "wait_start": {
      const anonymous = ev.waitId === null && (ev.toolName ?? null) === null;
      // probe B: a Notification follows the real request ~8 s later without any reference, so it is a
      // duplicate. Trade-off: ANY open wait suppresses an anonymous one, including an unrelated wait.
      // That loss is rare and self-healing (the next tool_end or stop clears the open wait). The rule
      // assumes the probe-B order: the named request comes first, the Notification about 8 s later.
      if (anonymous && rec.waits.size > 0) break;
      rec.waits.set(ev.waitId ?? anonWaitKey(ev.agentId, ev.toolName), ev.reason);
      break;
    }
    case "wait_end":
      if (rec.waits.delete(ev.waitId)) rec.seenAfterWait = true;
      break;
    case "stop": {
      const dedupe =
        rec.lastStopAt !== null &&
        ev.at - rec.lastStopAt < STOP_DEDUPE_MS &&
        (rec.lastRealPromptAt === null || rec.lastRealPromptAt < rec.lastStopAt);
      rec.phase = "done";
      rec.waits.clear();
      rec.detail = null;
      rec.errorType = null;
      if (ev.background) {
        rec.background = jobsOf(ev.background);
        rec.backgroundChangedAt = ev.at;
      }
      if (!dedupe || !rec.episode) rec.episode = { since: ev.at, seen: false };
      rec.lastStopAt = ev.at;
      rec.turnEndedAt = ev.at;
      return;
    }
    case "background_snapshot": {
      const next = jobsOf(ev.background);
      // an identical snapshot (e.g. every SubagentStop) must not reset the stale timer of a stuck job
      if (!sameJobs(rec.background, next)) rec.backgroundChangedAt = ev.at;
      rec.background = next;
      break;
    }
    case "stop_failure":
      rec.waits.clear();
      rec.detail = null;
      rec.errorType = ev.error;
      rec.seenAfterWait = false;
      rec.phase = THROTTLE_ERRORS.has(ev.error) ? "throttled" : "error";
      rec.turnEndedAt = ev.at;
      break;
    case "throttle_start":
      rec.phase = "throttled";
      rec.errorType = "quota";
      rec.turnEndedAt = ev.at;
      break;
    case "quota_resumed":
      if (rec.phase === "throttled") {
        rec.phase = "working";
        rec.errorType = null;
      }
      break;
    case "subagent_start":
      rec.background.set(ev.agentId, "agent");
      rec.backgroundChangedAt = ev.at;
      if (rec.phase === "working") rec.detail = "Subagent";
      break;
    case "subagent_stop":
      if (rec.background.delete(ev.agentId)) rec.backgroundChangedAt = ev.at;
      break;
    case "interrupted":
      rec.phase = "idle";
      rec.waits.clear();
      rec.detail = null;
      rec.errorType = null;
      break;
    case "renamed":
      rec.title = ev.title;
      break;
    case "compact":
      // Claude may compact after Stop with no event afterwards, so compaction alone never starts a
      // turn; a manual /compact while idle turns the session file busy, which covers that case
      if (rec.phase === "working") rec.detail = "Kompaktiert";
      else rec.compactedAt = ev.at;
      break;
    case "session_end":
      return;
  }
  if (rec.phase === "working") rec.compactedAt = null;
  updateEpisode(rec, before, ev.at);
}

/** `info` is stored by reference: callers pass a fresh object per read and must not mutate it. */
export function applyFile(rec: SessionRecord, info: SessionFileInfo, at: number): void {
  const before = deriveState(rec);
  const firstSighting = rec.file === null;
  const prev = rec.file?.status ?? null;
  const prevAt = rec.file?.statusAt ?? Number.POSITIVE_INFINITY;
  const ended = rec.phase !== "idle" && rec.phase !== "working";
  // a scan carries its start time: this one may have read the file before the turn ended
  const lead = ended && rec.turnEndedAt !== null ? rec.turnEndedAt - at : -1;
  const stale = info.status === "busy" && prev !== "busy" && lead >= 0 && lead <= SCAN_LEAD_MS;
  rec.file = stale ? { ...info, status: "idle" } : info;
  const now = rec.file.status;
  if (rec.fileLinkedAt === null) rec.fileLinkedAt = at;
  if (info.cwd) rec.cwd = info.cwd;

  if (firstSighting) {
    if (now === "waiting") rec.waits.set(FILE_WAIT_ID, waitReasonFor(info.waitingFor));
    else if (now === "busy" && rec.phase === "idle") rec.phase = "working";
  } else if (prev === "waiting" && now !== "waiting") {
    rec.waits.clear();
    if (now === "idle" && rec.phase === "working") rec.phase = "idle";
  } else if (prev !== "waiting" && now === "waiting") {
    rec.waits.set(FILE_WAIT_ID, waitReasonFor(info.waitingFor));
  } else if (now === "idle" && rec.phase === "working") {
    // idle in both reads with a newer status time: a whole turn, ended by Esc, ran between them
    if (prev === "busy" || (prev === "idle" && (info.statusAt ?? 0) > prevAt)) {
      rec.phase = "idle";
      rec.waits.clear();
    }
  }
  if (!firstSighting && now === "busy" && prev !== "busy" && rec.phase !== "working") {
    rec.phase = "working";
    rec.errorType = null;
  }
  if (rec.phase === "working") rec.compactedAt = null;
  updateEpisode(rec, before, at);
}
