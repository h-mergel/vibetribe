import type { ColorToken, GlyphName } from "../theme";
import type { PipelineTileState } from "./model";

/** Pipeline states take the accents of the session states (spec §4.1): no new colours. */
export const PIPELINE_COLOR: Record<PipelineTileState, ColorToken> = {
  failed: "error",
  manual: "permission",
  running: "working",
  // calm (no frame, no breathing), but green: the idle grey was too close to canceled
  success: "done",
  canceled: "offline",
};

/** State word and glyph of a pipeline key. */
export const PIPELINE_STATES: Record<PipelineTileState, { word: string; glyph: GlyphName }> = {
  failed: { word: "Failed", glyph: "octagon" },
  manual: { word: "Manual", glyph: "diamond" },
  running: { word: "Running", glyph: "dots" },
  success: { word: "Passed", glyph: "check" },
  canceled: { word: "Canceled", glyph: "dash" },
};

/** Notes that replace a whole GitLab tile: the source is off or has no usable token. */
export const PIPELINE_BLOCKING_NOTES: ReadonlySet<string> = new Set(["Set token"]);
