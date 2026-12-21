import type { BackTile } from "../back";
import type { EmptyTile } from "../empty";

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
  /** "Set token": replaces the dots. */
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
  /** "Not found" or "As of 14:32" in the footer; "Set token" replaces the tile. */
  note?: string | null;
}

/** Every tile of the pipeline family, as `renderPipeline` draws it. */
export type PipelineFamilyTile = PipelinesTile | PipelineTile | BackTile | EmptyTile;
