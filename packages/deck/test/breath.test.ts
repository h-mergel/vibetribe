import { describe, expect, it } from "vitest";
import {
  BREATH_LEVELS,
  BREATH_PERIOD_MS,
  breathLevel,
  breathStep,
  breathStepStart,
} from "../src/breath";

describe("breath helpers", () => {
  it("keep their values", () => {
    expect(BREATH_PERIOD_MS).toBe(1_200);
    expect(BREATH_LEVELS).toEqual([0.35, 0.675, 1, 0.675]);
    expect(breathLevel(1_600, 1_000)).toBe(1);
    expect(breathStepStart(1_700, 1_000)).toBe(1_600);
  });

  it("step through 0.35, 0.675, 1, 0.675 every 300 ms of a 1.2 s period", () => {
    expect([0, 299, 300, 600, 899, 900, 1_200].map((t) => breathLevel(t, 0))).toEqual([
      0.35, 0.35, 0.675, 1, 1, 0.675, 0.35,
    ]);
  });

  it("count steps from the start of the episode", () => {
    expect(breathStep(10_000, 10_000)).toBe(0);
    expect(breathStep(10_650, 10_000)).toBe(2);
  });

  it("stay on a step for a since in the future", () => {
    expect(BREATH_LEVELS).toContain(breathLevel(0, 500));
  });

  it("start the current 300 ms step", () => {
    expect(breathStepStart(10_000, 10_000)).toBe(10_000);
    expect(breathStepStart(10_299, 10_000)).toBe(10_000);
    expect(breathStepStart(10_300, 10_000)).toBe(10_300);
    expect(breathStepStart(70_100, 10_000)).toBe(70_000);
    expect(breathStepStart(70_399, 10_000)).toBe(70_300);
  });
});
