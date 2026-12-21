import { fit } from "../metrics";
import { DOWN, dotRing, healthFrame } from "../ring";
import { n, svgDoc, text } from "../svg";
import { C, S } from "../theme";
import type { PipelinesTile } from "./model";
import { PIPELINE_COLOR } from "./theme";

/**
 * GitLab pieces both variants share: the live key, the pipeline mark and the tile that only says
 * why there is nothing to show ("Set token").
 */

/**
 * The pipeline mark: three stages on a line, as GitLab draws a pipeline. `gap` is the distance
 * between two stage centres; the mark is `2 * gap + 2 * r + stroke` wide.
 */
export function pipelineMark(
  cx: number,
  cy: number,
  color: string,
  { gap = 17, r = 5.5, stroke = 3 }: { gap?: number; r?: number; stroke?: number } = {},
): string {
  const line = `<line x1="${n(cx - gap)}" y1="${n(cy)}" x2="${n(cx + gap)}" y2="${n(cy)}" stroke="${color}" stroke-width="${stroke}"/>`;
  const stages = [-gap, 0, gap]
    .map(
      (d) =>
        `<circle cx="${n(cx + d)}" cy="${n(cy)}" r="${r}" fill="${C.ground}" stroke="${color}" stroke-width="${stroke}"/>`,
    )
    .join("");
  return `<g id="vt-pipeline-glyph">${line}${stages}</g>`;
}

/** The note alone under a large faint mark; `strong` notes ask for an action ("Set token"). */
export function blockedTile(note: string, strokeText: number, frame = ""): string {
  const strong = note === "Set token";
  const weight = strong ? 700 : 400;
  return svgDoc(
    frame +
      pipelineMark(72, 56, C.faint, { gap: 24, r: 7, stroke: 3.4 }) +
      text(
        "vt-note",
        72,
        106,
        fit(note, 116, S.meta, weight),
        S.meta,
        weight,
        strong ? C.ink : C.muted,
        "middle",
        strokeText,
      ),
  );
}

/** Same tokens in both variants; `thickFrame` is the variant's thick frame width. */
export function pipelines(m: PipelinesTile, thickFrame: number, strokeText: number): string {
  const frame = healthFrame(m.health, thickFrame);
  if (m.note) return blockedTile(m.note, strokeText, frame);
  let out = frame;
  out += dotRing(
    "vt-pipelines-glyph",
    m.top && { color: C[PIPELINE_COLOR[m.top.state]], level: m.top.level },
    m.others.map((s) => C[PIPELINE_COLOR[s]]),
  );
  const centre = 72 + DOWN;
  if (m.overflow > 0) {
    out += pipelineMark(72, centre - 10, C.muted);
    out += text(
      "vt-overflow",
      72,
      centre + 24,
      // "+99" at most: the count of `clampNum` would read "+99+"
      `+${Math.min(m.overflow, 99)}`,
      20,
      700,
      C.muted,
      "middle",
    );
  } else out += pipelineMark(72, centre, C.muted);
  return svgDoc(out);
}
