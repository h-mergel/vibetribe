import { describe, expect, it } from "vitest";
import { KeyFrames } from "../src/key-frames";
import { FRAME_PRIORITY } from "../src/scheduler";

interface Tile {
  text: string;
  fail?: boolean;
}

function setup(accept: () => boolean = () => true) {
  const sent: string[] = [];
  const logs: string[] = [];
  const changes: boolean[] = [];
  const frames = new KeyFrames<Tile>({
    send: (id, image) => {
      if (!accept()) return false;
      sent.push(`${id}:${image}`);
      return true;
    },
    max: 100,
    log: (line) => logs.push(line),
    render: (t) => {
      if (t.fail) throw new Error("boom");
      return `<svg>${t.text}</svg>`;
    },
    signature: (t) => t.text,
    priority: (_t, changed) => {
      changes.push(changed);
      return changed ? FRAME_PRIORITY.state : FRAME_PRIORITY.clock;
    },
    errorText: (err) => String(err),
  });
  return { frames, sent, logs, changes };
}

describe("KeyFrames", () => {
  it("sends a refused frame again after the flush, as a changed one", () => {
    let ok = false;
    const { frames, sent, changes } = setup(() => ok);
    frames.draw("a", () => ({ text: "x" }), { breathes: false });
    frames.flush(0);
    expect(sent).toEqual([]);
    ok = true;
    frames.draw("a", () => ({ text: "x" }), { breathes: false });
    frames.flush(300);
    expect(sent).toHaveLength(1);
    expect(changes).toEqual([true, true]);
  });

  it("never shows the subject of a refused frame: the key is forgotten", () => {
    let ok = true;
    const { frames } = setup(() => ok);
    frames.draw("a", () => ({ text: "x" }), { subject: "s1", breathes: false });
    frames.flush(0);
    expect(frames.subjectOf("a")).toBe("s1");
    ok = false;
    frames.draw("a", () => ({ text: "y" }), { subject: "s2", breathes: false });
    frames.flush(300);
    expect(frames.subjectOf("a")).toBeNull();
  });

  it("backs off a refusing key from 250 ms up to 8 s", () => {
    const { frames } = setup(() => false);
    const drawAndFlush = (now: number) => {
      frames.draw("a", () => ({ text: "x" }), { breathes: false });
      frames.flush(now);
    };
    drawAndFlush(0);
    expect(frames.due("a", 249)).toBe(false);
    expect(frames.due("a", 250)).toBe(true);
    drawAndFlush(250);
    expect(frames.due("a", 749)).toBe(false);
    expect(frames.due("a", 750)).toBe(true);
    let now = 750;
    for (let i = 0; i < 10; i++) {
      drawAndFlush(now);
      now += 8_000;
    }
    drawAndFlush(now);
    expect(frames.due("a", now + 7_999)).toBe(false);
    expect(frames.due("a", now + 8_000)).toBe(true);
    expect(frames.due("a", now - 100_000)).toBe(false);
    expect(frames.due("b", 0)).toBe(true);
  });

  it("logs a failing tile once until it renders again, and again after remove", () => {
    const { frames, logs } = setup();
    const bad = () => ({ text: "x", fail: true });
    frames.draw("a", bad, { breathes: false });
    frames.draw("a", bad, { breathes: false });
    expect(logs).toEqual(["tile for a failed: Error: boom"]);
    frames.draw("a", () => ({ text: "x" }), { breathes: false });
    frames.draw("a", bad, { breathes: false });
    expect(logs).toHaveLength(2);
    frames.remove("a");
    frames.draw("a", bad, { breathes: false });
    expect(logs).toHaveLength(3);
  });
});
