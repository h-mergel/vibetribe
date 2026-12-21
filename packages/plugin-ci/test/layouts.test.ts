import { deviceOfType } from "@vibetribe/deck";
import { describe, expect, it } from "vitest";
import { CI_LAYOUT, PROFILES } from "../src/layouts";

describe("CI layout", () => {
  it("the CI layout has the back key top left and 14 pipeline keys", () => {
    expect(CI_LAYOUT).toHaveLength(3);
    for (const row of CI_LAYOUT) expect(row).toHaveLength(5);
    expect(CI_LAYOUT[0]?.[0]).toBe("back");
    const keys = CI_LAYOUT.flat();
    expect(keys.filter((k) => k === "back")).toHaveLength(1);
    expect(keys.filter((k) => k === "pipeline")).toHaveLength(14);
  });

  it("every profile layout fits its device", () => {
    for (const p of PROFILES) {
      const device = deviceOfType(p.deviceType);
      expect(device, p.entry).not.toBeNull();
      expect(p.layout).toHaveLength(device?.rows ?? -1);
      for (const row of p.layout) expect(row).toHaveLength(device?.columns ?? -1);
    }
  });
});
