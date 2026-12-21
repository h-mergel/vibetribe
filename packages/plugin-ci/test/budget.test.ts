import type { UnitView } from "@vibetribe/pipelines";
import { describe, expect, it } from "vitest";
import { breathingKeys, MAX_BREATHING } from "../src/deck/budget";
import { failed, unit } from "./fixtures";

const on = (units: (UnitView | null)[]) => units.map((u, i) => ({ keyId: `k${i}`, unit: u }));

describe("breathingKeys", () => {
  it("takes the keys of the two most urgent unseen failures", () => {
    const units = ["a", "b", "c", "d", "e"].map((id) => failed(id));
    expect(MAX_BREATHING).toBe(2);
    // keys in placement order, units on them in another order
    const keys = on([units[3], units[1], units[4], units[0], units[2]] as UnitView[]);
    expect(breathingKeys(keys, units)).toEqual(new Set(["k3", "k1"]));
  });

  it("skips empty keys, seen failures and other states", () => {
    const units = [
      unit("run"),
      failed("seen", { seen: true }),
      failed("x"),
      unit("ok", { state: "success" }),
      failed("y"),
      failed("z"),
    ];
    expect(breathingKeys(on([null, ...units]), units)).toEqual(new Set(["k3", "k5"]));
  });

  it("two keys with the same unit both count, the first placed one leads", () => {
    const units = [failed("a"), failed("b")];
    const keys = on([units[0], units[0], units[1]] as UnitView[]);
    expect(breathingKeys(keys, units)).toEqual(new Set(["k0", "k1"]));
  });

  it("is empty without unseen failures", () => {
    expect(breathingKeys([], [])).toEqual(new Set());
    const units = [unit("a"), failed("b", { seen: true })];
    expect(breathingKeys(on(units), units)).toEqual(new Set());
  });
});
