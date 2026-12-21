import { back } from "../back";
import { empty } from "../empty";
import { STROKE } from "../theme";
import { DEFAULT_VARIANT, type RenderOptions } from "../variant";
import { PIPELINE_LAYOUTS, pipelineKey } from "./key";
import { pipelines } from "./live";
import type { PipelineFamilyTile } from "./model";

/** One pipeline tile as a complete 144 x 144 SVG string. Pure; throws only on malformed input. */
export function renderPipeline(tile: PipelineFamilyTile, options: RenderOptions = {}): string {
  const variant = options.variant ?? DEFAULT_VARIANT;
  switch (tile.kind) {
    case "pipelines":
      return pipelines(
        tile,
        variant === "compact" ? STROKE.frameThick : STROKE.frameThickCalm,
        variant === "compact" ? 0 : STROKE.text,
      );
    case "pipeline":
      return pipelineKey(tile, PIPELINE_LAYOUTS[variant]);
    case "back":
      return back(tile, variant === "compact" ? STROKE.frameThick : STROKE.frameThickCalm);
    case "empty":
      return empty();
  }
}
