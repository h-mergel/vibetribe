import { DEFAULT_MAX_FRAMES } from "@vibetribe/deck";
import { DEFAULT_VARIANT, VARIANTS, type Variant } from "@vibetribe/render";

/** VIBETRIBE_MAX_FRAMES: images per second for the whole plugin (probe H), 1–100. */
export function parseMaxFrames(raw: string | undefined): number {
  const n = raw !== undefined && /^[0-9]+$/.test(raw) ? Number(raw) : Number.NaN;
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : DEFAULT_MAX_FRAMES;
}

/**
 * VIBETRIBE_VARIANT: the tile layout, "compact" or "comfortable" (default). Read once at start like
 * VIBETRIBE_MAX_FRAMES; anything else falls back to comfortable.
 */
export function parseVariant(raw: string | undefined): Variant {
  const wanted = raw?.trim().toLowerCase();
  return VARIANTS.find((v) => v === wanted) ?? DEFAULT_VARIANT;
}
