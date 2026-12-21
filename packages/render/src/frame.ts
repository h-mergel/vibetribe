import { n } from "./svg";
import { STROKE, TINT } from "./theme";
import type { Variant } from "./variant";

/**
 * A deliberate deviation from the handoff: the hardware bezel hides the
 * outer pixels of a key, so every frame's outer edge sits 2 px inside the tile (the handoff draws
 * it at 0–1 px). The outer corner radius stays as in the handoff.
 */
const FRAME_INSET = 2;
const FRAME_OUTER_RADIUS = { thick: 18, thin: 17.5, dashed: 17 } as const;

export type FrameKind = keyof typeof FRAME_OUTER_RADIUS;

/**
 * `vt-frame`: thick (accent, breathing opacity; stroke width per variant), thin (accent) or dashed
 * (offline).
 */
export function frame(kind: FrameKind, color: string, thickWidth: number, level = 1): string {
  const strokeWidth =
    kind === "thick" ? thickWidth : kind === "thin" ? STROKE.frameThin : STROKE.frameDash;
  const half = strokeWidth / 2;
  const xy = n(FRAME_INSET + half);
  const size = n(144 - 2 * (FRAME_INSET + half));
  const rx = n(FRAME_OUTER_RADIUS[kind] - half);
  const rect = `<rect id="vt-frame" x="${xy}" y="${xy}" width="${size}" height="${size}" rx="${rx}" fill="none" stroke="${color}" stroke-width="${strokeWidth}"`;
  if (kind === "thick") return `${rect} stroke-opacity="${n(level)}"/>`;
  if (kind === "thin") return `${rect}/>`;
  return `${rect} stroke-dasharray="6 6"/>`;
}

/** `vt-tint`: the accent behind an urgent key inside the variant's thick frame, at `TINT * level`. */
export function tint(variant: Variant, color: string, level: number): string {
  const opacity = n(TINT * level);
  return variant === "compact"
    ? `<rect id="vt-tint" x="9" y="9" width="126" height="126" rx="10" fill="${color}" fill-opacity="${opacity}"/>`
    : `<rect id="vt-tint" x="6" y="6" width="132" height="132" rx="12" fill="${color}" fill-opacity="${opacity}"/>`;
}
