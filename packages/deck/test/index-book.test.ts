import { describe, expect, it } from "vitest";
import { HIDDEN_RELEASE_MS, IndexBook } from "../src/index-book";

type Role = "slot" | "other";

function setup() {
  const keys = new Map<string, { role: string }>();
  const book = new IndexBook<Role>("slot", keys);
  const show = (id: string, role: Role = "slot") => {
    keys.set(id, { role });
    book.shown({ id, role });
  };
  const hide = (id: string) => keys.delete(id);
  return { book, show, hide };
}

describe("IndexBook", () => {
  it("a new key takes the smallest released index", () => {
    const { book, show, hide } = setup();
    show("a");
    show("b");
    show("c");
    hide("a");
    hide("b");
    expect(book.forget(1)).toBe(true);
    expect(book.forget(0)).toBe(true);
    show("d");
    expect(book.indexOf("d")).toBe(0);
    show("e");
    expect(book.indexOf("e")).toBe(1);
    show("f");
    expect(book.indexOf("f")).toBe(3);
  });

  it("a hidden key keeps its index for HIDDEN_RELEASE_MS", () => {
    const { book, show, hide } = setup();
    show("a");
    hide("a");
    book.hidden("a", 1_000);
    expect(book.releaseHidden(1_000 + HIDDEN_RELEASE_MS)).toEqual([]);
    expect(book.indexOf("a")).toBe(0);
    expect(book.releaseHidden(1_000 + HIDDEN_RELEASE_MS + 1)).toEqual([0]);
    expect(book.indexOf("a")).toBe(-1);
  });

  it("a key that shows again before the deadline keeps its index", () => {
    const { book, show, hide } = setup();
    show("a");
    hide("a");
    book.hidden("a", 0);
    show("a");
    expect(book.visibleIndexes()).toEqual([0]);
    // hidden again later: the deadline counts from the second hide
    hide("a");
    book.hidden("a", 30_000);
    expect(book.releaseHidden(30_000 + HIDDEN_RELEASE_MS)).toEqual([]);
    expect(book.indexOf("a")).toBe(0);
    expect(book.releaseHidden(30_000 + HIDDEN_RELEASE_MS + 1)).toEqual([0]);
  });

  it("keys of another role are ignored", () => {
    const { book, show } = setup();
    show("x", "other");
    show("a");
    expect(book.indexOf("x")).toBe(-1);
    expect(book.indexOf("a")).toBe(0);
    expect(book.count).toBe(1);
  });
});
