import { frame, tint } from "../frame";
import { glyph } from "../glyphs";
import { cleanTitle, fit, textWidth } from "../metrics";
import { n, svgDoc, text } from "../svg";
import { C, S, SAFE, STROKE } from "../theme";
import type { Variant } from "../variant";
import { blockedTile } from "./live";
import type { PipelineTile } from "./model";
import { PIPELINE_BLOCKING_NOTES, PIPELINE_COLOR, PIPELINE_STATES } from "./theme";

/** Radius of the blue dot that marks a running fix. */
const FIX_R = 6;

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

/** Margins and title sizes of the comfortable session slot, which a pipeline key follows. */
const CALM = { m: 14, max: 130, title: 22, titleStep: 20 } as const;

/** Per variant: the slot's header and footer lines, the project on the title line. */
export const PIPELINE_LAYOUTS: Record<Variant, PipelineLayout> = {
  comfortable: {
    m: CALM.m,
    max: CALM.max,
    // a 20 px glyph leaves "Canceled" its 18 px between glyph and margin
    glyph: { x: CALM.m, y: 17, size: 20 },
    word: { x: 38, y: 34 },
    titleY: 72,
    titleSizes: [CALM.title, CALM.titleStep, S.min],
    labelY: 99,
    footY: 126,
    fix: { cx: CALM.max - 6, cy: 27 },
    thickFrame: STROKE.frameThickCalm,
    tint: (color, level) => tint("comfortable", color, level),
    strokeText: STROKE.text,
  },
  compact: {
    m: 10,
    max: SAFE.max,
    glyph: { x: 10, y: 10, size: 28 },
    word: { x: 42, y: 31 },
    titleY: 64,
    titleSizes: [S.title, S.min],
    labelY: 88,
    footY: 127,
    fix: { cx: SAFE.max - 6, cy: 24 },
    thickFrame: STROKE.frameThick,
    tint: (color, level) => tint("compact", color, level),
    strokeText: 0,
  },
};
