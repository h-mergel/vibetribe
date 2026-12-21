import { describe, expect, it } from "vitest";
import { sessionView } from "../scripts/samples";
import { textWidth } from "../src/metrics";
import { slotTile } from "../src/sessions/fromCore";
import type { SlotTile } from "../src/sessions/model";
import { renderSession as render } from "../src/sessions/render";
import { C } from "../src/theme";
import { VARIANTS } from "../src/variant";
import { noBreath } from "./fakeBreath";

const tile: SlotTile = {
  kind: "slot",
  title: "atlas",
  state: "needs_input",
  badge: "WSL",
  wait: 59 * 60,
};
const element = (svg: string, id: string): string =>
  new RegExp(`<[^>]* id="${id}"[^>]*>|<\\w+ id="${id}"[^>]*>`).exec(svg)?.[0] ?? "";
const num = (el: string, name: string): number =>
  Number(new RegExp(` ${name}="([^"]+)"`).exec(el)?.[1]);

describe.each(VARIANTS)("a compacted idle session, %s", (variant) => {
  const idle: SlotTile = { kind: "slot", title: "atlas", state: "idle", badge: "WIN" };
  it("says Compact with the idle dash and grey", () => {
    const plain = render(idle, { variant });
    const svg = render({ ...idle, compacted: true }, { variant });
    expect(plain).toContain(">Idle</text>");
    expect(svg).toContain(">Compact</text>");
    expect(svg).not.toContain(">Idle</text>");
    expect(svg.replace(">Compact</text>", "")).toContain(`fill="${C.idle}"`);
  });

  it("keeps any other state word", () => {
    const working: SlotTile = { ...idle, state: "working", compacted: true };
    expect(render(working, { variant })).toContain(">Working</text>");
  });
});

describe.each(VARIANTS)("the origin badge, %s", (variant) => {
  it("of a Claude session has no box, with or without the agent given", () => {
    const svg = render(tile, { variant });
    expect(svg).not.toContain("vt-chip");
    expect(render({ ...tile, agent: "claude" }, { variant })).toBe(svg);
  });

  it.each(["WIN", "WSL", "MAC"] as const)("%s of an opencode session is dark on a box", (badge) => {
    const svg = render({ ...tile, badge, agent: "opencode" }, { variant });
    const chip = element(svg, "vt-chip");
    const text = element(svg, "vt-badge");
    expect(chip).toContain(`fill="${C.muted}"`);
    expect(text).toContain(`fill="${C.ground}"`);
    expect(svg).toContain(`>${badge}</text>`);
    expect(svg.indexOf("vt-chip")).toBeLessThan(svg.indexOf("vt-badge"));
    // the box holds the text and stays inside the safe area
    const left = num(chip, "x");
    const right = left + num(chip, "width");
    expect(num(text, "x")).toBeLessThan(right);
    expect(num(text, "x") - textWidth(badge, 18, 700)).toBeGreaterThan(left);
    expect(right).toBeLessThanOrEqual(134);
  });

  it.each([59, 59 * 60, 9 * 3600 + 59 * 60, 23 * 3600])("leaves the clock free (%i s)", (wait) => {
    const svg = render({ ...tile, badge: "WSL", agent: "opencode", wait }, { variant });
    const unit = element(svg, "vt-clock-unit");
    const word = /id="vt-clock-unit"[^>]*>([^<]*)</.exec(svg)?.[1] ?? "";
    const end = num(unit, "x") + textWidth(word, 18, 400);
    expect(num(element(svg, "vt-chip"), "x") - end).toBeGreaterThanOrEqual(2);
  });

  it("is fainter without a signal", () => {
    const svg = render({ ...tile, state: "no_signal", agent: "opencode" }, { variant });
    expect(element(svg, "vt-chip")).toContain(`fill="${C.faint}"`);
  });
});

it("the session's agent reaches its tile", () => {
  const ctx = { now: 0, animated: false, breath: noBreath };
  expect(slotTile({ ...sessionView, agent: "opencode" }, ctx).agent).toBe("opencode");
  expect(slotTile(sessionView, ctx).agent).toBe("claude");
});
