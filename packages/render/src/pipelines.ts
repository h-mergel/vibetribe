import { glyph } from "./glyphs";
import { DOWN, dotRing, healthFrame } from "./home";
import { cleanTitle, fit, textWidth } from "./metrics";
import type { PipelinesTile, PipelineTile } from "./model";
import { frame } from "./shared";
import { n, svgDoc, text } from "./svg";
import { C, PIPELINE_BLOCKING_NOTES, PIPELINE_COLOR, PIPELINE_STATES, S } from "./theme";

/**
 * GitLab pieces both variants share: the live key, the pipeline mark, the pipeline key builder
 * and the tile that only says why there is nothing to show ("GitLab off", "Set token").
 */

/** Radius of the blue dot that marks a running fix. */
const FIX_R = 6;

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

/** Where a variant puts the parts of a pipeline key. */
export interface PipelineLayout {
  /** left margin and right edge of text */
  m: number;
  max: number;
  glyph: { x: number; y: number; size: number };
  word: { x: number; y: number };
  titleY: number;
  /** project name sizes, largest first */
  titleSizes: readonly number[];
  labelY: number;
  footY: number;
  /** centre of the blue dot of a running fix */
  fix: { cx: number; cy: number };
  thickFrame: number;
  tint: (color: string, level: number) => string;
  strokeText: number;
}

const BADGE_GAP = 8;

/**
 * A pipeline key, laid out like a session slot: state glyph and word, project, branch or MR with
 * its badge ("you", or a clock for a schedule) at the end, and a footer with the clock, a note or
 * "Retrying". An unseen failure (`level` given) is framed thick and breathes; a seen one keeps a
 * thin frame.
 */
export function pipelineKey(m: PipelineTile, L: PipelineLayout): string {
  if (m.note && PIPELINE_BLOCKING_NOTES.has(m.note)) return blockedTile(m.note, L.strokeText);
  const t = (
    id: string,
    x: number,
    y: number,
    s: string,
    size: number,
    weight: 400 | 700,
    fill: string,
    anchor: "start" | "end" = "start",
  ): string => text(id, x, y, s, size, weight, fill, anchor, L.strokeText);
  const st = PIPELINE_STATES[m.state];
  const col = C[PIPELINE_COLOR[m.state]];
  const failed = m.state === "failed";
  const unseen = failed && m.level !== undefined;
  const width = L.max - L.m;
  let out = "";
  if (unseen) {
    const level = m.level ?? 1;
    out += L.tint(col, level) + frame("thick", col, L.thickFrame, level);
  } else if (failed) out += frame("thin", col, L.thickFrame);

  /* header: glyph + state word (+ the blue dot of a running fix) */
  out += glyph(st.glyph, col, { ...L.glyph, filled: unseen });
  const fixOn = failed && m.fixRunning;
  const fixW = fixOn ? 2 * FIX_R + 6 : 0;
  const room = L.max - L.word.x + 2 - fixW;
  const ws = textWidth(st.word, S.word, 700) <= room ? S.word : S.wordMin;
  out += text("vt-state-word", L.word.x, L.word.y, fit(st.word, room, ws, 700), ws, 700, col);
  if (fixOn)
    out += `<g id="vt-fix-glyph"><circle cx="${n(L.fix.cx)}" cy="${n(L.fix.cy)}" r="${FIX_R}" fill="${C.working}"/></g>`;

  /* project and branch */
  const project = cleanTitle(m.project);
  const ps = L.titleSizes.find((s) => textWidth(project, s, 400) <= width) ?? S.min;
  out += t("vt-title-1", L.m, L.titleY, fit(project, width, ps, 400), ps, 400, C.ink);
  // the badge ends the branch line: "you", or a clock for a scheduled pipeline (a word such as
  // "nightly" would leave a short branch name no room); a long branch name gives way to it
  let badgeW = 0;
  if (m.schedule) {
    out += glyph("hclock", C.muted, {
      id: "vt-schedule-glyph",
      x: L.max - 18,
      y: L.labelY - 16,
      size: 20,
    });
    badgeW = 18 + BADGE_GAP;
  } else if (m.own) {
    out += text("vt-badge", L.max, L.labelY, "you", S.meta, 700, C.muted, "end");
    badgeW = textWidth("you", S.meta, 700) + BADGE_GAP;
  }
  if (m.label) {
    const label = fit(cleanTitle(m.label), width - badgeW, S.meta, 400);
    out += t("vt-label", L.m, L.labelY, label, S.meta, 400, C.muted);
  }

  /* footer: a note, else "Retrying" while a fix runs, else the clock */
  if (m.note)
    out += t("vt-note", L.m, L.footY, fit(m.note, width, S.meta, 400), S.meta, 400, C.muted);
  else if (fixOn) out += t("vt-fix-word", L.m, L.footY, "Retrying", S.meta, 400, C.working);
  else if (m.since) {
    const cut = m.since.lastIndexOf(" ");
    const num = cut < 0 ? m.since : m.since.slice(0, cut);
    const unit = cut < 0 ? "" : m.since.slice(cut + 1);
    out += t("vt-clock", L.m, L.footY, num, S.clock, 700, C.ink);
    if (unit)
      out += t(
        "vt-clock-unit",
        L.m + textWidth(num, S.clock, 700) + 4,
        L.footY,
        unit,
        S.meta,
        400,
        C.muted,
      );
  }
  return svgDoc(out);
}
