import { describe, expect, it } from "vitest";
import { VARIANTS } from "../src/model";
import { statusRowYs } from "../src/status-layout";

describe("statusRowYs", () => {
  it("keeps the four- and five-row tables of the handoff", () => {
    expect(statusRowYs("comfortable", 4, false)).toEqual([36, 64, 92, 120]);
    expect(statusRowYs("comfortable", 4, true)).toEqual([32, 56, 80, 104]);
    expect(statusRowYs("comfortable", 5, false)).toEqual([32, 55, 78, 101, 124]);
    expect(statusRowYs("comfortable", 5, true)).toEqual([26, 46, 66, 86, 106]);
    expect(statusRowYs("compact", 4, false)).toEqual([33, 60, 87, 114]);
    expect(statusRowYs("compact", 4, true)).toEqual([30, 54, 78, 102]);
    expect(statusRowYs("compact", 5, false)).toEqual([29, 52, 75, 98, 121]);
    expect(statusRowYs("compact", 5, true)).toEqual([26, 46, 66, 86, 106]);
  });

  it.each(VARIANTS)("%s: three rows keep the four-row spacing around its middle", (variant) => {
    for (const alert of [false, true]) {
      const four = statusRowYs(variant, 4, alert);
      const three = statusRowYs(variant, 3, alert);
      const step = (four[1] ?? 0) - (four[0] ?? 0);
      const middle = ((four[0] ?? 0) + (four[3] ?? 0)) / 2;
      expect(three).toHaveLength(3);
      expect((three[1] ?? 0) - (three[0] ?? 0)).toBe(step);
      expect((three[2] ?? 0) - (three[1] ?? 0)).toBe(step);
      expect(Math.abs((three[1] ?? 0) - middle)).toBeLessThanOrEqual(0.5);
    }
  });

  it("uses the three-row table below three rows", () => {
    for (const variant of VARIANTS)
      for (const alert of [false, true])
        expect(statusRowYs(variant, 1, alert)).toEqual(statusRowYs(variant, 3, alert));
  });
});
