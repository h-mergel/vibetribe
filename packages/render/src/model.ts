import type { Agent, Badge, LimitLevel, SessionState } from "@vibetribe/core";

/**
 * Tile models of the Claude Design handoff (design-system/components/index.d.ts). Optional fields
 * may be left out, as in the reference samples; `fromCore` always fills them.
 */

/** Brief feedback on a pressed key (spec §9): a jump is under way, or there is nothing to jump to. */
export type KeyFlash = "jumping" | "no_target";

/**
 * Origin values of the handoff (`APP`, `WIN`, `WSL`, `REM`, `?`) plus `MAC`. Core produces only
 * WIN, WSL, MAC and REM; `APP` and `?` remain because the reference samples are fixed data.
 */
export type OriginBadge = Badge | "APP" | "?";

export interface SlotTile {
  kind: "slot";
  /** Desktop session name or folder; wrapped to 2 lines, emoji stripped, empty shows "–". */
  title: string;
  state: SessionState;
  badge: OriginBadge;
  /** opencode's badge stands in a box; absent = claude. */
  agent?: Agent;
  /** Seconds waited ("42 s", "3 min", "1:05 h", "12 h"); shown for the four waiting states. */
  wait?: number | null;
  /** Tool, "Subagent", "Kompaktiert", error kind or job split; shown whole or not at all. */
  detail?: string | null;
  bgCount?: number | null;
  /** Job count unchanged for 30 min: badge and word show "?". */
  bgStale?: boolean;
  /**
   * thick = unseen and needs me / error / Done, thin = seen, normal = none. Absent: thick for
   * done_unseen (handoff v2), none otherwise.
   */
  frame?: "thick" | "thin" | "normal";
  /** Accent opacity for frame and tint: 0.35, 0.675, 1 (breathing steps). */
  level?: number;
  /** working only: which of the three dots is lit (0–2). */
  tick?: number;
  /** Press feedback in the footer ("Open…" / "No link"); absent = none. */
  flash?: KeyFlash;
  /** idle only: Claude compacted the conversation in the background; the word reads "Compact". */
  compacted?: boolean;
}

export interface EmptyTile {
  kind: "empty";
}

export interface InboxTop {
  title: string;
  state: SessionState;
  /** seconds the top session has waited (comfortable shows it) */
  wait?: number | null;
}

export interface InboxTile {
  kind: "inbox";
  waiting: number;
  top: InboxTop | null;
  /** Running sessions without a visible slot, shown as "+N". */
  overflow?: number;
  /** While cycling (5 s window): 1-based position in the waiting list. */
  cycle?: { index: number; total: number } | null;
  /** Press feedback ("Open…" / "No link"); absent = none. */
  flash?: KeyFlash;
}

export interface LimitTile {
  kind: "limit";
  label: "5h" | "Week";
  usedPct: number | null;
  pacePct?: number | null;
  /** "42m", "2h 15m", "3d 4h" */
  resetIn?: string | null;
  level?: LimitLevel;
  ahead?: boolean;
  stale?: boolean;
  /** Replaces the reset line: "As of 14:32", "Sign in", "No data", "No window", "New window". */
  note?: string | null;
}

export interface ExtraTile {
  kind: "extra";
  /** Preformatted amount with currency sign, e.g. "€12.40"; null = no data. */
  used: string | null;
  limit: string | null;
  ratio: number | null;
  level?: LimitLevel;
  stale?: boolean;
  /** "As of 14:32", "Sign in", "No data", or why extra usage is inactive: "Disabled", "No credit",
   * "Limit hit", "Inactive" (the amount then shows "off"). */
  note?: string | null;
}

/** `off`: no source of this kind is configured (not an error); `missing`: a configured source is down. */
export type SourceHealth = "ok" | "stale" | "missing" | "off";

export interface StatusRow {
  /** "WIN", "WSL" (Windows) or "MAC" (Mac), "REM", "LIM", and "CI" while GitLab is on */
  source: string;
  health: SourceHealth;
}

export interface StatusTile {
  kind: "status";
  rows: StatusRow[];
  /** comfortable: all sources (5 s after a tap) */
  expanded?: boolean;
  /** At most 11 characters, e.g. "Port in use", "No token"; adds a thick error frame. */
  alert?: string | null;
}

/** The live key for the main screen: the logo's six dots, filled by the sessions. */
export interface HomeTile {
  kind: "home";
  /** The most urgent waiting session on the larger top dot; null: nobody waits. */
  top: {
    state: SessionState;
    /** Opacity while it breathes; absent or 1: solid. */
    level?: number;
  } | null;
  /** Further sessions by priority, clockwise from the top dot; only five fit. */
  others: SessionState[];
  /** Number in the centre of the circle; 0 shows none. */
  waiting: number;
  /** Worst source health: stale adds a thin frame, missing a thick one. */
  health?: "ok" | "stale" | "missing";
}

export interface BackTile {
  kind: "back";
}

/**
 * The key that opens the Claude platform dashboard (API credit balance): fixed words, no data.
 * No API tells the remaining credit, so the key only leads there.
 */
export interface CreditsTile {
  kind: "credits";
}

/** State of a GitLab branch unit as the tiles show it (pending and friends count as running). */
export type PipelineTileState = "failed" | "manual" | "running" | "success" | "canceled";

/**
 * The pipeline live key: the home key's six dots filled by the GitLab units, with a pipeline mark
 * in the centre instead of the count.
 */
export interface PipelinesTile {
  kind: "pipelines";
  /** The most urgent unit on the larger top dot; null: no units. */
  top: {
    state: PipelineTileState /** breath opacity; absent or 1: solid */;
    level?: number;
  } | null;
  /** The next units by urgency, clockwise from the top dot; only five fit. */
  others: PipelineTileState[];
  /** Units without a dot, shown as "+N" under the mark; 0 shows none. */
  overflow: number;
  /** "GitLab off" or "Set token": replaces the dots. */
  note?: string | null;
  /** GitLab health only: stale adds a thin frame, missing a thick one. */
  health?: "ok" | "stale" | "missing";
}

/** One GitLab branch unit on a key, laid out like a session slot. */
export interface PipelineTile {
  kind: "pipeline";
  /** Project name without its group. */
  project: string;
  /** Branch or "!42" for a merge request. */
  label: string;
  /** The user's own pipeline: badge "you". */
  own: boolean;
  /** From a pipeline schedule: a clock badge. */
  schedule: boolean;
  state: PipelineTileState;
  /** A newer pipeline of a failed unit runs: a blue dot and "Retrying". */
  fixRunning: boolean;
  /** How long the state has held, as the slot clock: "42 s", "3 min", "1:05 h", "12 h". */
  since?: string;
  /**
   * Only on an unseen failure: thick frame and tint at this opacity (breathing steps). A failure
   * without it has been seen and keeps a thin frame.
   */
  level?: number;
  /** "Not found" or "As of 14:32" in the footer; "Set token" or "GitLab off" replace the tile. */
  note?: string | null;
}

export type Tile =
  | SlotTile
  | EmptyTile
  | InboxTile
  | LimitTile
  | ExtraTile
  | StatusTile
  | HomeTile
  | BackTile
  | CreditsTile
  | PipelinesTile
  | PipelineTile;

/** comfortable (default): fewer elements, larger type; compact: every mandatory content of the brief. */
export type Variant = "comfortable" | "compact";

export const VARIANTS: readonly Variant[] = ["comfortable", "compact"];

export interface RenderOptions {
  variant?: Variant;
}
