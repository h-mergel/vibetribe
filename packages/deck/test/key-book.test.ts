import { describe, expect, it } from "vitest";
import { HIDDEN_RELEASE_MS } from "../src/index-book";
import { comparePlacement, KEYS_SETTLE_MS, KeyBook, type KeyBookPlacement } from "../src/key-book";

type P = KeyBookPlacement;

const slotKeys = (r: KeyBook<P>) => r.all().filter((k) => k.role === "slot");

const key = (id: string, row: number, column: number, device = "d1"): P => ({
  id,
  role: "slot",
  device,
  row,
  column,
});

describe("KeyBook", () => {
  it("lists keys in reading order per device, indexes follow first sight", () => {
    const r = new KeyBook<P>("slot");
    r.add(key("b", 1, 2), 0);
    r.add(key("a", 1, 0), 0);
    r.add(key("c", 2, 0), 0);
    r.add({ id: "inbox", role: "inbox", device: "d1", row: 0, column: 0 }, 0);
    r.add(key("z", 0, 0, "d0"), 0);
    expect(r.all().map((k) => k.id)).toEqual(["z", "inbox", "a", "b", "c"]);
    expect(slotKeys(r).map((k) => k.id)).toEqual(["z", "a", "b", "c"]);
    expect(r.indexOf("b")).toBe(0);
    expect(r.indexOf("a")).toBe(1);
    expect(r.indexOf("z")).toBe(3);
    expect(r.indexOf("inbox")).toBe(-1);
    expect(r.indexOf("nope")).toBe(-1);
  });

  it("does not renumber existing keys when a key appears at an earlier position", () => {
    const r = new KeyBook<P>("slot");
    r.add(key("a", 1, 0), 0);
    r.add(key("c", 1, 2), 0);
    r.add(key("b", 1, 1), 0);
    expect([r.indexOf("a"), r.indexOf("c"), r.indexOf("b")]).toEqual([0, 1, 2]);
    expect(slotKeys(r).map((k) => k.id)).toEqual(["a", "b", "c"]);
  });

  it("leaves page A's indexes unchanged when page B is first seen later", () => {
    const r = new KeyBook<P>("slot");
    r.add(key("a1", 1, 0), 0);
    r.add(key("a2", 1, 1), 0);
    r.remove("a1", 0);
    r.remove("a2", 0);
    r.add(key("b0", 0, 0), 0);
    r.add(key("b1", 0, 1), 0);
    expect([r.indexOf("a1"), r.indexOf("a2")]).toEqual([0, 1]);
    expect([r.indexOf("b0"), r.indexOf("b1")]).toEqual([2, 3]);
    r.add(key("a1", 1, 0), 0);
    expect(r.indexOf("a1")).toBe(0);
  });

  it("keeps the index of a moved key (same id, new coordinates)", () => {
    const r = new KeyBook<P>("slot");
    r.add(key("a", 1, 0), 0);
    r.add(key("b", 1, 1), 0);
    expect(r.add(key("a", 0, 4), 0)).toBe(true);
    expect(r.indexOf("a")).toBe(0);
    expect(r.indexOf("b")).toBe(1);
    expect(r.get("a")).toMatchObject({ row: 0, column: 4 });
    expect(r.indexCount).toBe(2);
    expect(r.all()).toHaveLength(2);
  });

  it("keeps the index of a key that disappears and reappears, and copies placements", () => {
    const r = new KeyBook<P>("slot");
    const p = key("a", 1, 0);
    r.add(p, 0);
    r.add(key("b", 1, 1), 0);
    p.column = 9;
    expect(r.get("a")?.column).toBe(0);
    r.remove("a", 0);
    expect(r.indexOf("b")).toBe(1);
    expect(r.indexOf("a")).toBe(0);
    expect(r.indexCount).toBe(2);
    expect(slotKeys(r).map((k) => k.id)).toEqual(["b"]);
    expect(r.all()).toHaveLength(1);
    r.add(key("a", 1, 0), 0);
    expect(r.indexOf("a")).toBe(0);
    expect(r.indexCount).toBe(2);
  });

  it("orders two devices deterministically and numbers by first sight across them", () => {
    const r = new KeyBook<P>("slot");
    r.add(key("y", 0, 0, "dev-b"), 0);
    r.add(key("x", 0, 0, "dev-a"), 0);
    r.add(key("x2", 0, 1, "dev-a"), 0);
    expect(slotKeys(r).map((k) => k.id)).toEqual(["x", "x2", "y"]);
    expect([r.indexOf("y"), r.indexOf("x"), r.indexOf("x2")]).toEqual([0, 1, 2]);
    expect(comparePlacement(key("p", 0, 0, "B"), key("q", 0, 0, "a"))).toBeLessThan(0);
    expect(comparePlacement(key("p", 0, 0), key("p", 0, 0))).toBe(0);
  });

  it.each([
    ["NaN row", { row: Number.NaN }],
    ["undefined column", { column: undefined }],
    ["fractional row", { row: 1.5 }],
    ["infinite column", { column: Number.POSITIVE_INFINITY }],
  ])("rejects a placement with %s", (_name, bad) => {
    const r = new KeyBook<P>("slot");
    const p = { ...key("a", 0, 0), ...bad } as unknown as P;
    expect(r.add(p, 0)).toBe(false);
    expect(r.all()).toHaveLength(0);
    expect(r.indexCount).toBe(0);
    expect(r.indexOf("a")).toBe(-1);
    expect(r.add(key("b", 0, 0), 0)).toBe(true);
    expect(r.indexOf("b")).toBe(0);
  });

  it("does not move or drop a known key on an invalid re-add", () => {
    const r = new KeyBook<P>("slot");
    r.add(key("a", 1, 1), 0);
    expect(r.add({ ...key("a", 0, 0), row: Number.NaN }, 0)).toBe(false);
    expect(r.get("a")).toMatchObject({ row: 1, column: 1 });
  });

  it("reports visibility per index, ascending", () => {
    const r = new KeyBook<P>("slot");
    r.add(key("a", 1, 0), 0);
    r.add(key("b", 1, 1), 0);
    r.add(key("c", 1, 2), 0);
    r.add({ id: "inbox", role: "inbox", device: "d1", row: 0, column: 0 }, 0);
    r.remove("b", 0);
    expect(r.visibleIndexes()).toEqual([0, 2]);
    expect(r.isVisibleIndex(0)).toBe(true);
    expect(r.isVisibleIndex(1)).toBe(false);
    expect(r.isVisibleIndex(7)).toBe(false);
  });

  it("keys of other roles get no slot index and leave the numbering alone", () => {
    const r = new KeyBook<P>("slot");
    r.add(key("a", 1, 0), 0);
    r.add({ id: "home", role: "home", device: "d1", row: 0, column: 0 }, 0);
    r.add({ id: "status", role: "status", device: "d1", row: 0, column: 1 }, 0);
    r.add(key("b", 1, 1), 0);
    expect([r.indexOf("a"), r.indexOf("b")]).toEqual([0, 1]);
    expect([r.indexOf("home"), r.indexOf("status")]).toEqual([-1, -1]);
    expect(r.indexCount).toBe(2);
  });

  it("is settled until a key changed, then only KEYS_SETTLE_MS after the last change", () => {
    const r = new KeyBook<P>("slot");
    expect(r.settled(0)).toBe(true);
    r.add(key("a", 0, 0), 1_000);
    expect(r.settled(1_000)).toBe(false);
    expect(r.settled(1_000 + KEYS_SETTLE_MS - 1)).toBe(false);
    expect(r.settled(1_000 + KEYS_SETTLE_MS)).toBe(true);
    r.remove("a", 5_000);
    expect(r.settled(5_000 + KEYS_SETTLE_MS - 1)).toBe(false);
    expect(r.settled(5_000 + KEYS_SETTLE_MS)).toBe(true);
  });

  it("counts a clock set back as settled", () => {
    const r = new KeyBook<P>("slot");
    r.add(key("a", 0, 0), 10_000);
    expect(r.settled(9_000)).toBe(true);
  });

  it("releases a hidden index only after HIDDEN_RELEASE_MS and returns it", () => {
    const r = new KeyBook<P>("slot");
    r.add(key("a", 0, 0), 0);
    r.add(key("b", 0, 1), 0);
    r.remove("a", 1_000);
    expect(r.releaseHidden(1_000 + HIDDEN_RELEASE_MS)).toEqual([]);
    expect(r.indexOf("a")).toBe(0);
    expect(r.releaseHidden(1_000 + HIDDEN_RELEASE_MS + 1)).toEqual([0]);
    expect(r.indexOf("a")).toBe(-1);
    expect(r.indexOf("b")).toBe(1);
  });

  it("does not release an index whose key came back", () => {
    const r = new KeyBook<P>("slot");
    r.add(key("a", 0, 0), 0);
    r.remove("a", 0);
    r.add(key("a", 0, 0), 10);
    expect(r.releaseHidden(HIDDEN_RELEASE_MS * 2)).toEqual([]);
    expect(r.indexOf("a")).toBe(0);
  });
});
