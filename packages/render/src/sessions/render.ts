import { back } from "../back";
import { empty } from "../empty";
import { STROKE } from "../theme";
import { DEFAULT_VARIANT, type RenderOptions } from "../variant";
import * as comfortable from "./comfortable";
import * as compact from "./compact";
import { credits, home } from "./home";
import type { SessionTile } from "./model";

const RENDERERS = { comfortable, compact } as const;

/**
 * One session tile as a complete 144 x 144 SVG string, like `VibeTribe.render(model, { variant })`
 * of the Claude Design reference renderer. Pure; throws only on malformed input.
 */
export function renderSession(tile: SessionTile, options: RenderOptions = {}): string {
  const variant = options.variant ?? DEFAULT_VARIANT;
  const v = RENDERERS[variant];
  switch (tile.kind) {
    case "slot":
      return v.slot(tile);
    case "empty":
      return empty();
    case "inbox":
      return v.inbox(tile);
    case "limit":
      return v.limit(tile);
    case "extra":
      return v.extra(tile);
    case "status":
      return v.status(tile);
    case "home":
      return home(tile, variant === "compact" ? STROKE.frameThick : STROKE.frameThickCalm);
    case "back":
      return back(tile, variant === "compact" ? STROKE.frameThick : STROKE.frameThickCalm);
    case "credits":
      return credits(variant === "compact" ? 0 : STROKE.text);
  }
}
