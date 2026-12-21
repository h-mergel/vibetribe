import { describe, expect, it } from "vitest";
import { planFrames } from "../src/deck/motion";

describe("planFrames", () => {
  it("lets everything run while breathing, clocks and dots fit into the budget", () => {
    expect(planFrames({ breathing: 2, secondClocks: 1, working: 2 })).toEqual({
      workingTicks: true,
      clockStepS: 1,
    });
    expect(planFrames({ breathing: 0, secondClocks: 0, working: 20 })).toEqual({
      workingTicks: true,
      clockStepS: 1,
    });
  });

  it("stops the working dots first when the budget is exceeded", () => {
    expect(planFrames({ breathing: 2, secondClocks: 2, working: 1 })).toEqual({
      workingTicks: false,
      clockStepS: 1,
    });
  });

  it("moves second clocks to 2 s steps when stopping the dots is not enough", () => {
    expect(planFrames({ breathing: 2, secondClocks: 3, working: 0 })).toEqual({
      workingTicks: false,
      clockStepS: 2,
    });
  });

  it("follows the configured maximum", () => {
    expect(planFrames({ breathing: 2, secondClocks: 3, working: 4 }, 20).workingTicks).toBe(true);
  });
});
