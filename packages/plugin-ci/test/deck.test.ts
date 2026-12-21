import type { PipelinesState } from "@vibetribe/pipelines";
import { describe, expect, it } from "vitest";
import { CiDeck } from "../src/deck/deck";
import type { CiKeyPlacement } from "../src/deck/keys";
import { CI_PROFILE } from "../src/ids";
import { failed, MIN, on, T0, unit } from "./fixtures";

const key = (
  id: string,
  role: CiKeyPlacement["role"],
  column: number,
  over: Partial<CiKeyPlacement> = {},
): CiKeyPlacement => ({
  id,
  role,
  back: false,
  device: "mk2",
  deviceType: 0,
  row: role === "pipelines" ? 0 : 1,
  column,
  ...over,
});
const LIVE = key("live", "pipelines", 0);
const BACK = key("back", "pipelines", 0, { back: true });
const PIPES = [0, 1, 2, 3, 4].map((c) => key(`p${c}`, "pipeline", c));

const svgOf = (image: string) => decodeURIComponent(image.slice("data:image/svg+xml,".length));

function harness(keys: CiKeyPlacement[], state: PipelinesState = on([]), token = true) {
  let current = state;
  let hasToken = token;
  const sends: { id: string; at: number; svg: string }[] = [];
  let at = T0;
  const d = new CiDeck({
    send: (id, image) => {
      sends.push({ id, at, svg: svgOf(image) });
      return true;
    },
    state: (now) => ({ ...current, now }),
    hasToken: () => hasToken,
    timeZone: "UTC",
  });
  for (const k of keys) d.keyAppeared(k, T0);
  const render = (now: number) => {
    at = now;
    d.render(now);
  };
  /** Renders every 250 ms from `from` through `to`. */
  const run = (from: number, to: number) => {
    for (let t = from; t <= to; t += 250) render(t);
  };
  return {
    d,
    sends,
    render,
    run,
    last: (id: string) => sends.filter((s) => s.id === id).at(-1)?.svg ?? "",
    set: (s: PipelinesState, token = hasToken) => {
      current = s;
      hasToken = token;
    },
  };
}

describe("CiDeck failures", () => {
  it("a tile that fails logs the error's name only", () => {
    const lines: string[] = [];
    const bad = unit("u1");
    Object.defineProperty(bad, "projectName", {
      get: () => {
        throw new Error("https://gitlab.example/secret");
      },
    });
    const d = new CiDeck({
      send: () => true,
      state: (now) => ({ ...on([bad]), now }),
      hasToken: () => true,
      log: (l) => lines.push(l),
    });
    d.keyAppeared(PIPES[0] as CiKeyPlacement, T0);
    d.render(T0);
    expect(lines).toEqual([`tile for ${PIPES[0]?.id} failed: Error`]);
  });
});

describe("CiDeck live key", () => {
  it("the back-mode live key goes to the previous profile", () => {
    const h = harness([BACK]);
    h.render(T0);
    expect(h.d.press("back", "short", T0)).toEqual([
      { type: "switch_profile", keyId: "back", device: "mk2" },
    ]);
    expect(h.d.press("back", "long", T0)).toEqual([]);
  });

  it("the back-mode live key keeps the health frame", () => {
    const h = harness([BACK]);
    h.render(T0);
    expect(h.last("back")).toContain("vt-back-glyph");
    expect(h.last("back")).not.toContain('id="vt-frame"');
    h.set(on([], { lastAt: T0 - 6 * MIN, error: "network error" }));
    h.render(T0 + 250);
    expect(h.last("back")).toContain("vt-back-glyph");
    expect(h.last("back")).toContain('id="vt-frame"');
  });

  it("the live key opens the CI profile on an MK.2", () => {
    const h = harness([LIVE]);
    h.render(T0);
    expect(h.d.press("live", "short", T0)).toEqual([
      { type: "switch_profile", keyId: "live", device: "mk2", profile: CI_PROFILE },
    ]);
    expect(h.d.press("live", "long", T0)).toEqual([]);
  });

  it("the live key gives no_profile on an unknown device", () => {
    const plus = key("plus", "pipelines", 0, { device: "plus", deviceType: 7 });
    const bare: CiKeyPlacement = { ...key("bare", "pipelines", 1), deviceType: undefined };
    const h = harness([plus, bare]);
    h.render(T0);
    expect(h.d.press("plus", "short", T0)).toEqual([
      { type: "no_profile", keyId: "plus", device: "plus" },
    ]);
    expect(h.d.press("bare", "short", T0)).toEqual([
      { type: "no_profile", keyId: "bare", device: "mk2" },
    ]);
  });
});

describe("CiDeck what the keys show", () => {
  const none: PipelinesState = { view: null, record: { lastAt: null, error: null }, now: T0 };

  it("no token shows Set token on live and pipeline keys", () => {
    const h = harness([LIVE, ...PIPES], none, false);
    h.render(T0);
    expect(h.last("live")).toContain("Set token");
    for (const p of PIPES) expect(h.last(p.id)).toContain("Set token");
    expect(h.d.press("p0", "short", T0)).toEqual([]);
  });

  it("a token without projects shows an empty live key", () => {
    const h = harness([LIVE, ...PIPES], none, true);
    h.render(T0);
    // before the first pass
    expect(h.last("live")).toContain("vt-pipelines-glyph");
    expect(h.last("live")).not.toContain("Set token");
    expect(h.last("p0")).toContain("vt-empty");
    h.set(on([], {}, { projects: [] }));
    h.render(T0 + 250);
    expect(h.last("live")).toContain("vt-pipelines-glyph");
    expect(h.last("live")).not.toContain("Set token");
    expect(h.last("p0")).toContain("vt-empty");
  });
});

describe("CiDeck pipeline keys", () => {
  it("a pipeline key opens its unit or marks it seen", () => {
    const h = harness([LIVE, ...PIPES], on([failed("u1")]));
    h.render(T0);
    expect(h.d.press("p0", "short", T0)).toEqual([{ type: "open_pipeline", unitId: "u1" }]);
    expect(h.d.press("p0", "long", T0)).toEqual([{ type: "pipeline_seen", unitId: "u1" }]);
  });

  it("an empty, blocked or vanished pipeline key does nothing", () => {
    const h = harness(PIPES, on([failed("u1")]));
    h.render(T0);
    expect(h.d.press("p1", "short", T0)).toEqual([]);
    expect(h.d.press("unknown", "short", T0)).toEqual([]);
    // the token is rejected: every pipeline key asks for one and none of them acts
    h.set(on([failed("u1")], { error: "token rejected" }));
    h.render(T0 + 250);
    expect(h.last("p0")).toContain("Set token");
    expect(h.d.press("p0", "short", T0 + 250)).toEqual([]);
    expect(h.d.press("p0", "long", T0 + 250)).toEqual([]);
    // the unit is gone before the key shows it
    h.set(on([]));
    expect(h.d.press("p0", "short", T0 + 300)).toEqual([]);
  });

  it("a press acts on the unit the key showed, not on what the table holds now", () => {
    const h = harness(PIPES.slice(0, 1), on([unit("calm")]));
    h.render(T0);
    // a more urgent unit takes the only key, but its image has not been rendered yet
    h.set(on([failed("hot"), unit("calm")]));
    expect(h.d.press("p0", "short", T0 + 100)).toEqual([{ type: "open_pipeline", unitId: "calm" }]);
    h.render(T0 + 1_000);
    expect(h.d.press("p0", "short", T0 + 1_000)).toEqual([
      { type: "open_pipeline", unitId: "hot" },
    ]);
  });

  it("a unit keeps its key across a page switch and gives it up once the key is gone for a minute", () => {
    const h = harness(PIPES.slice(0, 2), on([unit("a"), unit("b")]));
    h.render(T0);
    expect(h.last("p0")).toContain(">a<");
    expect(h.last("p1")).toContain(">b<");
    h.d.keyDisappeared("p0", T0 + 1_000);
    h.render(T0 + 2_000);
    h.d.keyAppeared(PIPES[0] as CiKeyPlacement, T0 + 3_000);
    h.render(T0 + 4_000);
    expect(h.last("p0")).toContain(">a<");
    h.d.keyDisappeared("p0", T0 + 5_000);
    h.render(T0 + 64_000);
    expect(h.last("p1")).toContain(">b<");
    // gone for over a minute: the more urgent unit takes the calmer one's visible key
    h.render(T0 + 66_000);
    expect(h.last("p1")).toContain(">a<");
    const p5 = key("p5", "pipeline", 4, { row: 2 });
    h.d.keyAppeared(p5, T0 + 66_500);
    h.render(T0 + 67_500);
    expect(h.last("p5")).toContain(">b<");
  });

  it("five unseen failures: clocks still tick, at most two keys breathe", () => {
    // two breathing keys take 8 frames a second and one stays free: one second clock fits
    const units = [
      failed("u0"),
      failed("u1"),
      failed("u2"),
      failed("u3", { since: T0 - 5 * MIN }),
      failed("u4", { since: T0 - 5 * MIN }),
    ];
    const h = harness(PIPES, on(units));
    h.run(T0, T0 + 3_000);
    const breathing = (id: string) =>
      h.sends.some((s) => s.id === id && /stroke-opacity="0\.\d+"/.test(s.svg));
    expect(PIPES.map((p) => breathing(p.id))).toEqual([true, true, false, false, false]);
    // the still keys keep their thick frame at full level
    expect(h.last("p4")).toContain('stroke-opacity="1"');
    const clock = (svg: string) => /id="vt-clock"[^>]*>([^<]*)</.exec(svg)?.[1];
    for (const id of ["p0", "p1", "p2"])
      for (let second = 0; second < 3; second++) {
        const from = T0 + second * 1_000;
        const frames = h.sends.filter((s) => s.id === id && s.at >= from && s.at < from + 1_000);
        expect(
          frames.map((f) => clock(f.svg)),
          `${id} in second ${second}`,
        ).toContain(String(30 + second));
      }
  });

  it("the live key counts among the two breathing keys", () => {
    const units = ["u0", "u1", "u2", "u3", "u4"].map((id) => failed(id));
    const h = harness([LIVE, ...PIPES], on(units));
    h.run(T0, T0 + 3_000);
    const breathing = (id: string) =>
      h.sends.some(
        (s) =>
          s.id === id &&
          /(stroke|fill)-opacity="0\.\d+"/.test(s.svg.replace(/<rect id="vt-tint"[^>]*>/, "")),
      );
    expect([LIVE, ...PIPES].map((k) => breathing(k.id))).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it("a unit seen while two keys breathe and eight clocks tick shows at once", () => {
    const keys = Array.from({ length: 10 }, (_, i) =>
      key(`k${i}`, "pipeline", i % 5, { row: 1 + Math.floor(i / 5) }),
    );
    const units = [
      failed("u0"),
      failed("u1"),
      ...[2, 3, 4, 5, 6, 7, 8, 9].map((i) => unit(`u${i}`)),
    ];
    const h = harness(keys, on(units));
    h.run(T0, T0 + 3_000);
    h.set(on([failed("u0", { seen: true }), ...units.slice(1)]));
    const before = h.sends.length;
    h.render(T0 + 3_250);
    const sent = h.sends.slice(before).filter((s) => s.id === "k0");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.svg).not.toMatch(/stroke-opacity/);
  });
});
