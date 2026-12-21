import { clampNum } from "../clock";
import { COUNT_LEFT, COUNT_RIGHT, countSize, DOWN, dotRing, healthFrame } from "../ring";
import { svgDoc, text } from "../svg";
import { C, S } from "../theme";
import type { HomeTile } from "./model";
import { STATES } from "./theme";

const CAP_HEIGHT = 0.73;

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
