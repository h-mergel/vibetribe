import { describe, expect, it } from "vitest";
import type {
  PipelineFamilyTile,
  PipelinesTile,
  PipelineTile,
  PipelineTileState,
} from "../src/pipelines/model";
import { renderPipeline as render } from "../src/pipelines/render";
import { PIPELINE_COLOR } from "../src/pipelines/theme";
import { C } from "../src/theme";
import { VARIANTS } from "../src/variant";

const STATES: [PipelineTileState, string, string][] = [
  ["failed", "Failed", C.error],
  ["manual", "Manual", C.permission],
  ["running", "Running", C.working],
  // calm green, told apart from the grey of canceled
  ["success", "Passed", C.done],
  ["canceled", "Canceled", C.offline],
];

const key = (over: Partial<PipelineTile> = {}): PipelineTile => ({
  kind: "pipeline",
  project: "shop-api",
  label: "main",
  own: false,
  schedule: false,
  state: "failed",
  fixRunning: false,
  since: "3 min",
  ...over,
});

const live = (over: Partial<PipelinesTile> = {}): PipelinesTile => ({
  kind: "pipelines",
  top: null,
  others: [],
  overflow: 0,
  ...over,
});

const dot = (svg: string, i: number): string =>
  new RegExp(`<g id="vt-pipelines-glyph-${i}">(<circle [^>]*/>)</g>`).exec(svg)?.[1] ?? "";

describe.each(VARIANTS)("pipeline tiles (%s)", (variant) => {
  const draw = (m: PipelineFamilyTile): string => render(m, { variant });

  it("draws every pipeline state in its colour in both variants", () => {
    for (const [state, word, color] of STATES) {
      expect(C[PIPELINE_COLOR[state]]).toBe(color);
      const svg = draw(key({ state }));
      expect(svg).toMatch(
        new RegExp(`<text id="vt-state-word"[^>]*fill="${color}"[^>]*>${word}</text>`),
      );
      expect(svg).toContain(">shop-api<");
      expect(svg).toContain(">main<");
      expect(dot(draw(live({ top: { state }, others: [state] })), 0)).toContain(`fill="${color}"`);
      expect(dot(draw(live({ top: { state }, others: [state] })), 1)).toContain(`fill="${color}"`);
    }
  });

  it("an unseen failure is framed and breathes, other states are calm", () => {
    const svg = draw(key({ state: "failed", level: 0.35 }));
    expect(svg).toMatch(/<rect id="vt-frame"[^>]*stroke-opacity="0.35"/);
    for (const state of ["manual", "running", "success", "canceled"] as const)
      expect(draw(key({ state }))).not.toContain("vt-frame");
    expect(dot(draw(live({ top: { state: "failed", level: 0.35 } })), 0)).toContain(
      'fill-opacity="0.35"',
    );
  });

  it("fix running shows Retrying and a running dot", () => {
    const svg = draw(key({ state: "failed", fixRunning: true }));
    expect(svg).toMatch(
      new RegExp(`<text id="vt-fix-word"[^>]*fill="${C.working}"[^>]*>Retrying<`),
    );
    expect(svg).toMatch(new RegExp(`<g id="vt-fix-glyph"><circle [^>]*fill="${C.working}"`));
    expect(svg).toMatch(/>Failed</);
    expect(draw(key({ state: "failed" }))).not.toContain("Retrying");
  });

  it("the clock, the badge and a note share the footer; the note wins", () => {
    const svg = draw(key({ own: true, since: "42 s" }));
    expect(svg).toContain(">42<");
    expect(svg).toContain(">s<");
    expect(svg).toContain(">you<");
    expect(draw(key({ schedule: true }))).toContain('id="vt-schedule-glyph"');
    expect(draw(key({ schedule: true }))).toContain(">main<");
    const noted = draw(key({ own: true, note: "As of 14:32" }));
    expect(noted).toContain(">As of 14:32<");
    expect(noted).not.toContain("vt-clock");
  });

  it("the live key shows overflow and the Set token note", () => {
    const full = draw(
      live({ top: { state: "failed" }, others: ["running", "running"], overflow: 3 }),
    );
    expect(full).toContain(">+3<");
    expect(draw(live({ top: { state: "failed" }, overflow: 120 }))).toContain(">+99<");
    expect(full).toContain('id="vt-pipeline-glyph"');
    expect(draw(live({ top: { state: "failed" } }))).not.toContain("vt-overflow");
    const off = draw(live({ note: "Set token" }));
    expect(off).toContain(">Set token<");
    expect(off).not.toContain("vt-pipelines-glyph-0");
    expect(off).not.toContain("vt-frame");
  });

  it("the live key frames GitLab trouble: thin amber when stale, thick red when down", () => {
    const frame = (health: PipelinesTile["health"]): string =>
      /<rect id="vt-frame"[^>]*\/>/.exec(draw(live({ health })))?.[0] ?? "";
    expect(frame("ok")).toBe("");
    expect(frame("stale")).toContain(`stroke="${C.permission}"`);
    expect(frame("missing")).toContain(`stroke="${C.error}"`);
  });

  it("a pipeline key without its source shows only the note", () => {
    for (const note of ["Set token"]) {
      const svg = draw(key({ note, project: "", label: "" }));
      expect(svg).toContain(`>${note}<`);
      expect(svg).not.toContain("vt-state-word");
    }
  });
});
