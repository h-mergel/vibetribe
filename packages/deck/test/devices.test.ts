import { describe, expect, it } from "vitest";
import { DEVICES, deviceOfModel, deviceOfType } from "../src/devices";

describe("device table", () => {
  it("knows the 15-key Stream Deck by type and by model", () => {
    expect(deviceOfModel("20GBL9901")?.type).toBe(0);
    expect(deviceOfType(0)).toMatchObject({ columns: 5, rows: 3 });
    expect(deviceOfType(0)).toBe(deviceOfModel("20GBL9901"));
  });

  it("returns null for an unknown or missing type and an unknown model", () => {
    expect(deviceOfType(7)).toBeNull();
    expect(deviceOfType(undefined)).toBeNull();
    expect(deviceOfModel("nope")).toBeNull();
  });

  it("lists every device once", () => {
    expect(new Set(DEVICES.map((d) => d.type)).size).toBe(DEVICES.length);
    expect(new Set(DEVICES.map((d) => d.model)).size).toBe(DEVICES.length);
  });
});
