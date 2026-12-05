import { clampNum } from "./labels";
import type { HomeTile } from "./model";
import { countSize, frame } from "./shared";
import { n, svgDoc, text } from "./svg";
import { C, HEALTH, S, STATES, STROKE } from "./theme";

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
const CAP_HEIGHT = 0.73;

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
export function healthFrame(health: HomeTile["health"], thickFrame: number): string {
  if (health === "missing") return frame("thick", C[HEALTH.missing.color], thickFrame);
  if (health === "stale") return frame("thin", C[HEALTH.stale.color], thickFrame);
  return "";
}

/** Same tokens in both variants; `thickFrame` is the variant's thick frame width. */
export function home(m: HomeTile, thickFrame: number): string {
  let out = healthFrame(m.health, thickFrame);
  out += dotRing(
    "vt-home-glyph",
    m.top && { color: C[STATES[m.top.state].color], level: m.top.level },
    m.others.map((s) => C[STATES[s].color]),
  );
  if (m.waiting > 0) {
    const count = clampNum(m.waiting);
    const size = countSize(count, "", COUNT_LEFT, COUNT_RIGHT);
    const y = 72 + DOWN + (size * CAP_HEIGHT) / 2;
    out += text("vt-count", 72, y, count, size, 700, C.ink, "middle");
  }
  return svgDoc(out);
}

/**
 * The API credits key: "API" large, "Credits" under it, and an arrow up right for "opens a page".
 * Same in both variants apart from the text stroke.
 */
export function credits(strokeText: number): string {
  return svgDoc(
    `<g id="vt-open-glyph"><path d="M96 30H114V48M114 30L94 50" fill="none" stroke="${C.muted}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></g>` +
      text("vt-api", 72, 86, "API", S.count, 700, C.ink, "middle") +
      text("vt-label", 72, 118, "Credits", S.meta, 400, C.muted, "middle", strokeText),
  );
}

/** The key inside the bundled profile that leads back to the previous one: an arrow, nothing else. */
export function back(): string {
  return svgDoc(
    `<g id="vt-back-glyph"><path d="M92 72H52M68 54L50 72L68 90" fill="none" stroke="${C.ink}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></g>`,
  );
}
