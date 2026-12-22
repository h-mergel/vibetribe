import { describe, expect, it } from "vitest";
import { DEVICES, deviceOfType } from "../src/devices";

describe("device table", () => {
  it("knows the 15-key Stream Deck by type and by model", () => {
    expect(DEVICES[0]?.model).toBe("20GBL9901");
    expect(deviceOfType(0)).toMatchObject({ columns: 5, rows: 3 });
    expect(deviceOfType(0)).toBe(DEVICES[0]);
  });

  it("returns null for an unknown or missing type", () => {
    expect(deviceOfType(7)).toBeNull();
    expect(deviceOfType(undefined)).toBeNull();
  });

  it("lists every device once", () => {
    expect(new Set(DEVICES.map((d) => d.type)).size).toBe(DEVICES.length);
    expect(new Set(DEVICES.map((d) => d.model)).size).toBe(DEVICES.length);
  });
});
