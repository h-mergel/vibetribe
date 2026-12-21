import type { PipelineFamilyTile } from "../src/pipelines/model";
import { renderPipeline } from "../src/pipelines/render";
import type { SessionTile } from "../src/sessions/model";
import { renderSession } from "../src/sessions/render";
import type { RenderOptions } from "../src/variant";

/** A tile of either family, as the gallery and the measurements list them. */
export type AnyTile = SessionTile | PipelineFamilyTile;

/** Draws a tile with the renderer of its family; back and empty keys look the same in both. */
export function renderAny(tile: AnyTile, options: RenderOptions = {}): string {
  return tile.kind === "pipelines" || tile.kind === "pipeline"
    ? renderPipeline(tile, options)
    : renderSession(tile, options);
}
