import { KeyBook } from "@vibetribe/deck";
import { describe, expect, it } from "vitest";
import { defaultMk2Layout, KEY_ROLES, type KeyPlacement } from "../src/deck/keys";

const slotKeys = (r: KeyBook<KeyPlacement>) => r.all().filter((k) => k.role === "slot");

describe("key roles", () => {
  it("knows exactly the Code roles", () => {
    expect([...KEY_ROLES].sort()).toEqual([
      "credits",
      "extra",
      "home",
      "inbox",
      "limit5h",
      "limitWeek",
      "slot",
      "status",
    ]);
  });
});

describe("defaultMk2Layout", () => {
  it("is the spec §6.1 layout: top row roles, ten slots below", () => {
    const keys = defaultMk2Layout();
    expect(keys).toHaveLength(15);
    expect(keys.slice(0, 5).map((k) => k.role)).toEqual([
      "inbox",
      "limit5h",
      "limitWeek",
      "extra",
      "status",
    ]);
    expect(keys.filter((k) => k.role === "slot")).toHaveLength(10);
    expect(keys[14]).toEqual({ id: "mk2:2:4", role: "slot", device: "mk2", row: 2, column: 4 });
    expect(new Set(keys.map((k) => k.role))).toEqual(
      // the home and API credits keys are placed by the user, not by this layout
      new Set(KEY_ROLES.filter((r) => r !== "home" && r !== "credits")),
    );
  });

  it("is row-major with the top row ids and columns", () => {
    const keys = defaultMk2Layout();
    expect(keys.map((k) => k.id)).toEqual(
      [0, 1, 2].flatMap((row) => [0, 1, 2, 3, 4].map((column) => `mk2:${row}:${column}`)),
    );
    expect(keys.slice(0, 5).map((k) => [k.id, k.row, k.column])).toEqual([
      ["mk2:0:0", 0, 0],
      ["mk2:0:1", 0, 1],
      ["mk2:0:2", 0, 2],
      ["mk2:0:3", 0, 3],
      ["mk2:0:4", 0, 4],
    ]);
    expect(keys.slice(5, 10).map((k) => k.id)).toEqual([0, 1, 2, 3, 4].map((c) => `mk2:1:${c}`));
    const r = new KeyBook<KeyPlacement>("slot");
    for (const k of keys) r.add(k, 0);
    expect(slotKeys(r).map((k) => r.indexOf(k.id))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("uses a custom device argument for device and ids", () => {
    const keys = defaultMk2Layout("deck-2");
    expect(keys.every((k) => k.device === "deck-2")).toBe(true);
    expect(keys[0]?.id).toBe("deck-2:0:0");
    expect(keys[14]?.id).toBe("deck-2:2:4");
  });
});
