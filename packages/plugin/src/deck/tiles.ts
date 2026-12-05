import {
  breathLevel,
  breathStepStart,
  type InboxSummary,
  loginLeft,
  needsAttention,
  type SessionView,
  waitingInOrder,
} from "@vibetribe/core";
import {
  GITLAB_NO_TOKEN,
  GITLAB_NOT_FOUND,
  GITLAB_SOURCE,
  GITLAB_TLS_ERROR,
  GITLAB_TOKEN_REJECTED,
  type Health,
  type HubState,
  INGRESS_PORT_PREFIX,
  INGRESS_TOKEN_MESSAGE,
  REMOTE_SOURCE,
  SETUP_SOURCE,
  type UnitView,
} from "@vibetribe/hub";
import {
  clockParts,
  type EmptyTile,
  extraTile,
  formatClock,
  type HomeTile,
  homeTile,
  inboxTile,
  type KeyFlash,
  limitTile,
  type PipelinesTile,
  type PipelineTile,
  type SourceHealth,
  type StatusRow,
  type StatusTile,
  slotTile,
  type Tile,
  waitSeconds,
} from "@vibetribe/render";
import { BUNDLED_PROFILE, BUNDLED_PROFILE_DEVICE_TYPE } from "../ids";
import type { KeyPlacement } from "./keys";
import type { DeckCommand, PressKind } from "./press";

/** What the inbox key shows (`inboxView`). */
export interface InboxView {
  summary: InboxSummary;
  /** 1-based position among the waiting sessions while cycling */
  cycle: { index: number; total: number } | null;
}

export interface TileContext {
  now: number;
  /** session ids that breathe this frame (core `animatedIds`) */
  animated: Set<string>;
  /** session id per visible slot index, null = empty slot */
  slotIds: (string | null)[];
  inbox: InboxView;
  timeZone?: string;
  /** press feedback by key id (Deck flashes); absent = none */
  flash?: ReadonlyMap<string, KeyFlash>;
  /** lit working dot, 0–2 (Deck motion); default 0 */
  tick?: number;
  /** step of clocks under one minute (budget guard); default 1 */
  clockStepS?: 1 | 2;
  /** status keys that show all sources (5 s after a tap) */
  expanded?: ReadonlySet<string>;
  /** pipeline keys show unseen failures fixed instead of breathing (budget too small, spec §9) */
  pipelineStill?: boolean;
  /** the unit a pipeline key holds (Deck pipeline slots); absent = none */
  pipelineUnitOf?: (keyId: string) => UnitView | null;
}

interface StatusSource {
  source: string;
  matches: (name: string) => boolean;
}

/** The rows that make up Claude's health: the only ones `homeHealth` reads. */
const CLAUDE_STATUS_SOURCES: readonly StatusSource[] = [
  { source: "WIN", matches: (n) => n === "sessions:win" },
  { source: "WSL", matches: (n) => n.startsWith("sessions:wsl:") },
  { source: "REM", matches: (n) => n === REMOTE_SOURCE },
  { source: "LIM", matches: (n) => n === "usage" },
];

/** The fifth row, shown only while GitLab is on; it never counts for Claude's health. */
const CI_STATUS_SOURCE: StatusSource = { source: "CI", matches: (n) => n === GITLAB_SOURCE };

/** After this long without a good pass the GitLab data counts as old ("As of", stale). */
const GITLAB_STALE_MS = 5 * 60_000;
/** A token that runs out within this time is a warning (spec §10). */
const GITLAB_TOKEN_WARN_MS = 7 * 86_400_000;
const GITLAB_TOKEN_ERRORS: ReadonlySet<string> = new Set([GITLAB_NO_TOKEN, GITLAB_TOKEN_REJECTED]);

/** The token is missing or rejected: the pipeline keys ask for one. */
function gitlabNeedsToken(state: HubState): boolean {
  const error = state.sources[GITLAB_SOURCE]?.error;
  return state.gitlab !== null && !!error && GITLAB_TOKEN_ERRORS.has(error);
}

/**
 * GitLab's own health, from its source record and the token only (spec §10): down while the token
 * is missing or rejected, or the server's certificate is not trusted ("TLS error"); stale while the last good pass is older than 5 min (or never came and
 * a call failed) or the token runs out within 7 days; ok otherwise. A failed pass alone is not
 * enough: the data stays and is only stale once it is old. Null while GitLab is off.
 */
function gitlabHealth(state: HubState, now: number): Health | null {
  const view = state.gitlab;
  if (view === null) return null;
  const rec = Object.entries(state.sources).find(([n]) => CI_STATUS_SOURCE.matches(n))?.[1];
  if (rec?.error && (GITLAB_TOKEN_ERRORS.has(rec.error) || rec.error === GITLAB_TLS_ERROR))
    return "missing";
  const old =
    rec !== undefined &&
    (rec.lastAt === null ? rec.error !== null : now - rec.lastAt > GITLAB_STALE_MS);
  const expiring = view.tokenExpiresAt !== null && view.tokenExpiresAt - now < GITLAB_TOKEN_WARN_MS;
  return old || expiring ? "stale" : "ok";
}

function claudeRows(state: HubState): StatusRow[] {
  return CLAUDE_STATUS_SOURCES.map((s) => ({
    source: s.source,
    health: healthOf(state, s.matches),
  }));
}

const HEALTH_RANK: Record<Health, number> = { ok: 0, stale: 1, missing: 2 };

/**
 * Worst health among the sources of one kind. A kind without any configured source is `off`
 * (not configured, not an error); a configured source that is down stays `missing`.
 */
function healthOf(state: HubState, matches: (name: string) => boolean): SourceHealth {
  let worst: Health | null = null;
  for (const [name, h] of Object.entries(state.sources)) {
    if (!matches(name)) continue;
    if (worst === null || HEALTH_RANK[h.health] > HEALTH_RANK[worst]) worst = h.health;
  }
  return worst ?? "off";
}

/**
 * Short English alert for the status key (≤ 11 chars, handoff): the ingress first, then hooks
 * that are not set up; null when both are fine.
 */
export function statusAlert(state: HubState): string | null {
  const error = state.sources.ingress?.error;
  if (!error) {
    if (state.sources[SETUP_SOURCE]?.error) return "Setup";
    // LIM alone would only say "down"; this says why and what to do
    return state.limits.auth === "expired" ? "Sign in" : null;
  }
  if (error.startsWith(INGRESS_PORT_PREFIX)) return "Port in use";
  if (error.includes(INGRESS_TOKEN_MESSAGE)) return "No token";
  return "Error";
}

/**
 * `expanded`: the comfortable tile lists all sources instead of only the faulty ones. The CI row
 * follows the four Claude rows only while GitLab is on.
 */
export function statusTile(state: HubState, expanded = false): StatusTile {
  const ci = gitlabHealth(state, state.now);
  return {
    kind: "status",
    rows: [
      ...claudeRows(state),
      ...(ci === null ? [] : [{ source: CI_STATUS_SOURCE.source, health: ci }]),
    ],
    alert: statusAlert(state),
    ...(expanded ? { expanded: true } : {}),
  };
}

/**
 * What the inbox shows: normally the most urgent waiting session; while cycling (5 s after a
 * press) the session that press jumped to (`cycleId`, core `InboxCycler.current`), with its
 * position among the sessions waiting now. A session that stopped waiting ends the cycle display.
 * "+N" (spec §6.3) counts the sessions that need attention and are not on a visible key
 * (`onKeys`); calm sessions without a key are no reason to look at the inbox.
 */
export function inboxView(
  state: HubState,
  onKeys: ReadonlySet<string | null>,
  cycleId: string | null = null,
): InboxView {
  const waiting = waitingInOrder(state.sessions);
  const i = cycleId === null ? -1 : waiting.findIndex((v) => v.id === cycleId);
  const cycled = waiting[i];
  const summary = {
    top: cycled ?? waiting[0] ?? null,
    waitingCount: waiting.length,
    overflowCount: state.sessions.filter((v) => needsAttention(v) && !onKeys.has(v.id)).length,
  };
  return { summary, cycle: cycled ? { index: i + 1, total: waiting.length } : null };
}

/**
 * What a press on a limit key asks for: signing in while the key shows "Sign in" or the login
 * warning, short or long (holding the key is what people try); otherwise, short only, a refresh
 * (5h, Week) or the page where the user switches Extra Usage on or off. Null: nothing.
 */
export function limitKeyPress(
  role: "limit5h" | "limitWeek" | "extra",
  { extra, auth, loginExpiresAt }: HubState["limits"],
  kind: PressKind,
  now: number,
): DeckCommand | null {
  if (role === "extra") {
    if (extraTile(extra, auth).note === "Sign in") return { type: "open_sign_in" };
    return kind === "short" ? { type: "open_usage" } : null;
  }
  if (auth === "expired" || loginLeft(loginExpiresAt, now) !== null)
    return { type: "open_sign_in" };
  return kind === "short" ? { type: "refresh_usage" } : null;
}

/**
 * The worst the status key would report for Claude; its alert counts as down. The CI row never
 * counts (spec §4.4): GitLab trouble shows only on the CI row and the pipeline live key.
 */
export function homeHealth(state: HubState): NonNullable<HomeTile["health"]> {
  const rows = claudeRows(state);
  if (statusAlert(state) || rows.some((r) => r.health === "missing")) return "missing";
  return rows.some((r) => r.health === "stale") ? "stale" : "ok";
}

/**
 * Breath opacity of a unit: only an unseen failure breathes. While pipeline keys must stand still
 * it keeps its unseen look at full level, without moving.
 */
function unitLevel(unit: UnitView, ctx: TileContext): number | null {
  if (unit.state !== "failed" || unit.seen) return null;
  return ctx.pipelineStill ? 1 : breathLevel(ctx.now, unit.since);
}

/**
 * The pipeline live key: the most urgent unit on top (the hub lists them in urgency order), the
 * next five around it, the rest as "+N". Its frame is GitLab's health alone.
 */
export function pipelinesTile(state: HubState, ctx: TileContext): PipelinesTile {
  const health = gitlabHealth(state, ctx.now);
  const units = state.gitlab?.units ?? [];
  const base: PipelinesTile = { kind: "pipelines", top: null, others: [], overflow: 0 };
  if (health === null) return { ...base, note: "GitLab off" };
  if (gitlabNeedsToken(state)) return { ...base, note: "Set token", health };
  const top = units[0];
  const level = top ? unitLevel(top, ctx) : null;
  return {
    kind: "pipelines",
    top: top ? { state: top.state, ...(level === null ? {} : { level }) } : null,
    others: units.slice(1, 6).map((u) => u.state),
    overflow: Math.max(0, units.length - 6),
    health,
  };
}

/** A tile that only says why a pipeline key cannot show its unit. */
const blockedPipeline = (note: string): PipelineTile => ({
  kind: "pipeline",
  project: "",
  label: "",
  own: false,
  schedule: false,
  state: "canceled",
  fixRunning: false,
  note,
});

/**
 * Whether pipeline keys hide their units: GitLab is off, or its token is missing or rejected
 * (they say "GitLab off" or "Set token" instead, and a press on them does nothing).
 */
export function pipelinesBlocked(state: HubState, _now: number): boolean {
  return state.gitlab === null || gitlabNeedsToken(state);
}

/**
 * One pipeline key: "GitLab off" or "Set token" whatever unit it holds, empty without a unit,
 * otherwise the unit with "Not found" (its project is gone) or "As of 14:32" (old data) in the
 * footer. The clock reads like the slot's wait clock; while breathing it moves with the breath.
 */
export function pipelineTile(
  unit: UnitView | null,
  state: HubState,
  ctx: TileContext,
): PipelineTile | EmptyTile {
  if (pipelinesBlocked(state, ctx.now))
    return blockedPipeline(state.gitlab === null ? "GitLab off" : "Set token");
  if (!unit) return { kind: "empty" };
  const level = unitLevel(unit, ctx);
  const clockAt =
    level === null || ctx.pipelineStill ? ctx.now : breathStepStart(ctx.now, unit.since);
  const lastAt = state.sources[GITLAB_SOURCE]?.lastAt ?? null;
  const project = state.gitlab?.projects.find((p) => p.id === unit.projectId);
  let note: string | null = null;
  if (project?.error === GITLAB_NOT_FOUND) note = "Not found";
  else if (lastAt !== null && ctx.now - lastAt > GITLAB_STALE_MS)
    note = `As of ${formatClock(lastAt, ctx.timeZone)}`;
  return {
    kind: "pipeline",
    project: unit.projectName,
    label: unit.label,
    own: unit.own,
    schedule: unit.schedule,
    state: unit.state,
    fixRunning: unit.fixRunning,
    since: clockParts(waitSeconds(unit.since, clockAt, ctx.clockStepS ?? 1)).join(" "),
    ...(level === null ? {} : { level }),
    note,
  };
}

/**
 * The session whose breath each visible home key shows: one entry per key, none while the most
 * urgent session does not breathe. The key inside the bundled profile only shows its arrow.
 */
export function breathingHomes(
  keys: readonly KeyPlacement[],
  views: SessionView[],
  animated: ReadonlySet<string>,
): SessionView[] {
  const top = waitingInOrder(views)[0];
  if (!top || !animated.has(top.id)) return [];
  return keys.filter((k) => k.role === "home" && !k.back).map(() => top);
}

/** A short press on a home key: back, into the bundled profile, or none exists for this device. */
export function homeKeyPress(key: KeyPlacement): DeckCommand {
  if (key.back) return { type: "switch_profile", keyId: key.id, device: key.device };
  return profileKeyPress(key, BUNDLED_PROFILE);
}

/**
 * Into a bundled profile (home key: VibeTribe, pipeline live key: VibeTribe Pipelines), or none
 * exists for this device: both profiles are made for the 15-key Stream Deck only.
 */
export function profileKeyPress(key: KeyPlacement, profile: string): DeckCommand {
  const target = { keyId: key.id, device: key.device };
  return key.deviceType === BUNDLED_PROFILE_DEVICE_TYPE
    ? { type: "switch_profile", ...target, profile }
    : { type: "no_profile", ...target };
}

/**
 * The tile one key shows for the given hub state. `slotIndex` is the key's position among the
 * slot keys (ignored for other roles). Pure; the deck decides when to render.
 */
export function tileFor(
  key: KeyPlacement,
  slotIndex: number,
  state: HubState,
  ctx: TileContext,
): Tile {
  const { limits } = state;
  switch (key.role) {
    case "slot": {
      const id = ctx.slotIds[slotIndex] ?? null;
      const view = id === null ? undefined : state.sessions.find((v) => v.id === id);
      if (!view) return { kind: "empty" };
      return slotTile(view, {
        now: ctx.now,
        animated: ctx.animated.has(view.id),
        flash: ctx.flash?.get(key.id) ?? null,
        tick: ctx.tick ?? 0,
        clockStepS: ctx.clockStepS ?? 1,
      });
    }
    case "inbox":
      return inboxTile(ctx.inbox.summary, {
        now: ctx.now,
        flash: ctx.flash?.get(key.id) ?? null,
        cycle: ctx.inbox.cycle,
        clockStepS: ctx.clockStepS ?? 1,
      });
    case "limit5h":
      return limitTile(
        "5h",
        limits.fiveHour,
        limits.auth,
        ctx.now,
        ctx.timeZone,
        limits.noWindow.includes("five_hour"),
        loginLeft(limits.loginExpiresAt, ctx.now),
      );
    case "limitWeek":
      return limitTile(
        "Week",
        limits.sevenDay,
        limits.auth,
        ctx.now,
        ctx.timeZone,
        limits.noWindow.includes("seven_day"),
        loginLeft(limits.loginExpiresAt, ctx.now),
      );
    case "extra":
      return extraTile(limits.extra, limits.auth, ctx.timeZone);
    case "status":
      return statusTile(state, ctx.expanded?.has(key.id) ?? false);
    case "home":
      if (key.back) return { kind: "back" };
      return { ...homeTile(state.sessions, ctx), health: homeHealth(state) };
    case "pipelines":
      return pipelinesTile(state, ctx);
    case "pipeline":
      return pipelineTile(ctx.pipelineUnitOf?.(key.id) ?? null, state, ctx);
    case "credits":
      return { kind: "credits" };
  }
}
