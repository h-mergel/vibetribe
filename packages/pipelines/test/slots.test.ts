import { describe, expect, it } from "vitest";
import { PipelineSlots } from "../src/domain/slots";

const unit = (id: string) => ({ id });

describe("PipelineSlots", () => {
  it("a unit keeps its key; a more urgent unit takes the least urgent key when full", () => {
    const t = new PipelineSlots();
    const ids = () => [0, 1, 2].map((i) => t.idAt(i));
    t.sync([unit("a"), unit("b")], 3, [0, 1, 2]);
    expect(ids()).toEqual(["a", "b", null]);
    // a new order alone moves nobody
    t.sync([unit("b"), unit("a")], 3, [0, 1, 2]);
    expect(ids()).toEqual(["a", "b", null]);
    // free keys are filled in urgency order
    t.sync([unit("b"), unit("a"), unit("c")], 3, [0, 1, 2]);
    expect(ids()).toEqual(["a", "b", "c"]);
    // full: the most urgent new unit takes the key of the least urgent visible one (c)
    const four = [unit("d"), unit("b"), unit("a"), unit("c")];
    t.sync(four, 3, [0, 1, 2]);
    expect(ids()).toEqual(["a", "b", "d"]);
    expect(t.overflow(four)).toBe(1);
    // a less urgent new unit waits for a free key
    t.sync([...four, unit("e")], 3, [0, 1, 2]);
    expect(ids()).toEqual(["a", "b", "d"]);
    expect(t.overflow([...four, unit("e")])).toBe(2);
    // a unit that ends frees its key for the most urgent waiting one
    t.sync([unit("d"), unit("b"), unit("c"), unit("e")], 3, [0, 1, 2]);
    expect(ids()).toEqual(["c", "b", "d"]);
    // a unit on a hidden key keeps it; a new one takes the least urgent visible key (b's)
    t.sync([unit("x"), unit("d"), unit("b"), unit("c")], 3, [1, 2]);
    expect(ids()).toEqual(["c", "x", "d"]);
    expect(t.idAt(7)).toBeNull();
  });

  it("without displacing (keys still settling) only free keys are filled", () => {
    const t = new PipelineSlots();
    t.sync([unit("a")], 1, [0]);
    t.sync([unit("z"), unit("a")], 1, [0], false);
    expect(t.idAt(0)).toBe("a");
    t.release(0);
    expect(t.idAt(0)).toBeNull();
  });
});
