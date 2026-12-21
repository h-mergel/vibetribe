import { frame } from "./frame";
import { textWidth } from "./metrics";
import { n } from "./svg";
import { C, type FrameHealth, HEALTH, S, STROKE } from "./theme";

/**
 * The logo as a live key: six dots on a circle (top first, then clockwise) as in
 * imgs/plugin/marketplace.svg, moved down so that all of it stays inside the safe area.
 */
export const DOWN = 2;
const DOTS: readonly { cx: number; cy: number; r: number }[] = [
  { cx: 72, cy: 26, r: 18 },
  { cx: 111.8, cy: 49, r: 13 },
  { cx: 111.8, cy: 95, r: 13 },
  { cx: 72, cy: 118, r: 13 },
  { cx: 32.2, cy: 95, r: 13 },
  { cx: 32.2, cy: 49, r: 13 },
];

/** The count sits between the left and the right dots. */
export const COUNT_LEFT = 47;
export const COUNT_RIGHT = 97;

function dot(prefix: string, i: number, color: string | null, level = 1): string {
  const d = DOTS[i] ?? { cx: 0, cy: 0, r: 0 };
  const at = `cx="${d.cx}" cy="${d.cy + DOWN}"`;
  const circle =
    color === null
      ? `<circle ${at} r="${n(d.r - STROKE.frameThin / 2)}" fill="none" stroke="${C.line}" stroke-width="${STROKE.frameThin}"/>`
      : `<circle ${at} r="${d.r}" fill="${color}"${level < 1 ? ` fill-opacity="${n(level)}"` : ""}/>`;
  return `<g id="${prefix}-${i}">${circle}</g>`;
}

/**
 * The six dots: the top one in `top` (with its breath level), the others clockwise; a missing
 * colour draws an empty ring. `prefix` names the groups (`vt-home-glyph-0` …).
 */
export function dotRing(
  prefix: string,
  top: { color: string; level?: number } | null,
  others: readonly string[],
): string {
  let out = top ? dot(prefix, 0, top.color, top.level) : dot(prefix, 0, null);
  for (let i = 1; i < DOTS.length; i++) out += dot(prefix, i, others[i - 1] ?? null);
  return out;
}

/** Frame of a live key: stale thin amber, missing thick red, nothing otherwise. */
export function healthFrame(health: FrameHealth | undefined, thickFrame: number): string {
  if (health === "missing") return frame("thick", C[HEALTH.missing.color], thickFrame);
  if (health === "stale") return frame("thin", C[HEALTH.stale.color], thickFrame);
  return "";
}

/** Count (+ "/total") shrinks 34 → 28 → 24 → 20 to fit between x0 and the right limit. */
export function countSize(big: string, of: string, x0: number, right: number): number {
  for (const size of [S.count, 28, 24, 20]) {
    if (x0 + textWidth(big, size, 700) + (of ? 4 + textWidth(of, S.unit, 700) : 0) <= right)
      return size;
  }
  return 20;
}
