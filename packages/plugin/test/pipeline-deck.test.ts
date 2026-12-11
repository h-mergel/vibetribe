import { GITLAB_SOURCE, type GitlabView, type HubState, type UnitView } from "@vibetribe/hub";
import { describe, expect, it } from "vitest";
import { contentSignature } from "../src/deck/frame";
import type { KeyPlacement } from "../src/deck/keys";
import { PipelineSlots } from "../src/deck/pipeline-slots";
import { pipelinesTile, pipelineTile } from "../src/deck/tiles";
import { BUNDLED_PROFILE, PIPELINES_PROFILE } from "../src/ids";
import { deckHarness, hubState, session, T0, waiting } from "./helpers";

const unit = (id: string, over: Partial<UnitView> = {}): UnitView => ({
  id,
  projectId: 1,
  projectName: "shop-api",
  label: id,
  main: false,
  own: false,
  schedule: false,
  state: "running",
  fixRunning: false,
  seen: false,
  since: T0 - 30_000,
  target: { projectId: 1, pipelineId: 7, webUrl: "https://gitlab.example/p/7", failed: false },
  ...over,
});
const failed = (id: string) => unit(id, { state: "failed" });

const gitlab = (units: UnitView[]): GitlabView => ({
  user: "h2k",
  tokenExpiresAt: null,
  units,
  projects: [{ id: 1, name: "shop-api", error: null }],
});

/** GitLab on and healthy (its last pass just now), with these units in urgency order. */
const on = (units: UnitView[], over: Partial<HubState> = {}): HubState =>
  hubState({
    sources: { [GITLAB_SOURCE]: { health: "ok", lastAt: T0, error: null } },
    gitlab: gitlab(units),
    ...over,
  });

const k = (id: string, role: KeyPlacement["role"], row: number, column: number): KeyPlacement => ({
  id,
  role,
  device: "mk2",
  row,
  column,
});
const LIVE: KeyPlacement = { ...k("live", "pipelines", 0, 0), deviceType: 0 };
const PIPES = [0, 1, 2].map((c) => k(`p${c}`, "pipeline", 1, c));
const SLOTS = [0, 1].map((c) => k(`s${c}`, "slot", 2, c));
const STATUS = "mk2:0:4";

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

describe("Deck pipeline keys", () => {
  const keys = [LIVE, ...PIPES, ...SLOTS];

  it("pipelines live key opens the pipelines profile; pipeline key opens or marks seen", () => {
    const { d } = deckHarness({ keys, max: 100 });
    d.update(on([failed("u1")]), [], T0);
    d.tick(T0);
    expect(d.press("live", "short", T0)).toEqual([
      { type: "switch_profile", keyId: "live", device: "mk2", profile: PIPELINES_PROFILE },
    ]);
    expect(d.press("live", "long", T0)).toEqual([]);
    expect(d.press("p0", "short", T0)).toEqual([{ type: "open_pipeline", unitId: "u1" }]);
    expect(d.press("p0", "long", T0)).toEqual([{ type: "pipeline_seen", unitId: "u1" }]);
  });

  it("back in the pipelines profile returns to the VibeTribe profile it was opened from", () => {
    const claudeBack: KeyPlacement = { ...k("cback", "home", 0, 0), back: true, deviceType: 0 };
    const live: KeyPlacement = { ...LIVE, column: 4 };
    const pipesBack: KeyPlacement = { ...k("pback", "home", 0, 0), back: true, deviceType: 0 };
    const { d } = deckHarness({ keys: [claudeBack, live], max: 100 });
    d.update(on([unit("u1")]), [], T0);
    expect(d.press("live", "short", T0)).toEqual([
      { type: "switch_profile", keyId: "live", device: "mk2", profile: PIPELINES_PROFILE },
    ]);
    // the pipelines profile replaces the VibeTribe profile's keys
    d.keyDisappeared("cback", T0 + 10);
    d.keyDisappeared("live", T0 + 10);
    d.keyAppeared(pipesBack, T0 + 20);
    for (const p of PIPES) d.keyAppeared(p, T0 + 20);
    expect(d.press("pback", "short", T0 + 1000)).toEqual([
      { type: "switch_profile", keyId: "pback", device: "mk2", profile: BUNDLED_PROFILE },
    ]);
    // back in the VibeTribe profile, its own back key leaves to the previous profile as before
    d.keyDisappeared("pback", T0 + 1010);
    for (const p of PIPES) d.keyDisappeared(p.id, T0 + 1010);
    d.keyAppeared(claudeBack, T0 + 1020);
    d.keyAppeared(live, T0 + 1020);
    expect(d.press("cback", "short", T0 + 2000)).toEqual([
      { type: "switch_profile", keyId: "cback", device: "mk2" },
    ]);
  });

  it("opened from the user's own profile, back in the pipelines profile goes to the previous one", () => {
    const pipesBack: KeyPlacement = { ...k("pback", "home", 0, 0), back: true, deviceType: 0 };
    const { d } = deckHarness({ keys: [LIVE], max: 100 });
    d.update(on([unit("u1")]), [], T0);
    d.press("live", "short", T0);
    d.keyDisappeared("live", T0 + 10);
    d.keyAppeared(pipesBack, T0 + 20);
    for (const p of PIPES) d.keyAppeared(p, T0 + 20);
    expect(d.press("pback", "short", T0 + 1000)).toEqual([
      { type: "switch_profile", keyId: "pback", device: "mk2" },
    ]);
  });

  it("a pipelines live key on a device without the bundled profile gives no_profile", () => {
    const plus = { ...LIVE, id: "plus", device: "plus", deviceType: 7 };
    const { d } = deckHarness({ keys: [plus], max: 100 });
    d.update(hubState(), [], T0);
    expect(d.press("plus", "short", T0)).toEqual([
      { type: "no_profile", keyId: "plus", device: "plus" },
    ]);
  });

  it("an empty pipeline key does nothing", () => {
    const { d, svgOf } = deckHarness({ keys, max: 100 });
    d.update(on([failed("u1")]), [], T0);
    d.tick(T0);
    expect(d.press("p1", "short", T0)).toEqual([]);
    expect(d.press("p1", "long", T0)).toEqual([]);
    // GitLab off: every pipeline key says so and none of them acts
    d.update(hubState(), [], T0 + 250);
    d.tick(T0 + 250);
    expect(svgOf("p0")).toContain("GitLab off");
    expect(d.press("p0", "short", T0 + 250)).toEqual([]);
    expect(d.press("p0", "long", T0 + 250)).toEqual([]);
  });

  /** Ticks every 250 ms from `from` to `to`; the key ids sent per flush. */
  const ticks = (h: ReturnType<typeof deckHarness>, from: number, to: number) => {
    const perFlush: { at: number; ids: string[] }[] = [];
    for (let t = from; t <= to; t += 250) {
      const before = h.sends.length;
      h.d.tick(t);
      perFlush.push({ at: t, ids: h.sends.slice(before).map((s) => s.id) });
    }
    return perFlush;
  };
  const isPipe = (id: string) => id === "live" || /^p\d$/.test(id);
  const old = (id: string) => unit(id, { state: "failed", since: T0 - 600_000 });

  it("with a full frame budget Claude frames go first and pipeline keys wait", () => {
    const sessions = [waiting("a", T0), waiting("b", T0)];
    const units = [old("u0"), old("u1"), old("u2")];
    const run = (withPipelines: boolean) => {
      const h = deckHarness({ keys: withPipelines ? keys : SLOTS, max: 10 });
      // reserve 2 × 4 + 1 = 9: nothing is left for pipeline keys while both sessions breathe
      h.d.update(on(units, { sessions }), [], T0);
      return { ...h, perFlush: ticks(h, T0, T0 + 4_000) };
    };
    const base = run(false);
    const mixed = run(true);
    const claude = (s: { id: string }[]) => s.filter((x) => !isPipe(x.id));
    expect(claude(mixed.sends)).toEqual(claude(base.sends));
    // only the first image of each pipeline key: a key must never stay blank
    expect(mixed.sends.filter((s) => isPipe(s.id)).map((s) => s.id)).toEqual(
      expect.arrayContaining(["live", "p0", "p1", "p2"]),
    );
    expect(mixed.sends.filter((s) => isPipe(s.id))).toHaveLength(4);
    // once the sessions are seen, the pipeline keys get their frames
    const seen = sessions.map((s) => ({ ...s, state: "idle" as const, episodeSeen: true }));
    mixed.d.update(on(units, { sessions: seen }), [], T0 + 4_250);
    ticks(mixed, T0 + 4_250, T0 + 6_000);
    for (const id of ["live", "p0", "p1", "p2"]) expect(mixed.sentTo(id)).toBeGreaterThan(0);
  });

  it("a pipeline key shows GitLab coming on while Claude's keys use the whole budget", () => {
    const sessions = [waiting("a", T0), waiting("b", T0)];
    const h = deckHarness({ keys, max: 10 });
    // at start the hub has no GitLab view yet: the keys say "GitLab off"
    h.d.update(hubState({ sessions }), [], T0);
    ticks(h, T0, T0 + 2_000);
    expect(h.svgOf("live")).toContain("GitLab off");
    h.d.update(on([old("u0")], { sessions }), [], T0 + 2_250);
    // one low frame per second is left: the four keys follow one after another
    ticks(h, T0 + 2_250, T0 + 7_250);
    expect(h.svgOf("live")).not.toContain("GitLab off");
    expect(h.svgOf("p0")).toContain("Failed");
  });

  it("breathing pipeline keys leave room for a burst of Claude state changes", () => {
    const top = (id: string, role: KeyPlacement["role"], column: number): KeyPlacement => ({
      ...k(id, role, 0, column),
      ...(role === "home" ? { deviceType: 0 } : {}),
    });
    const claudeKeys = [
      top("inbox", "inbox", 1),
      top("status", "status", 2),
      top("home", "home", 3),
    ];
    const units = [failed("u0"), failed("u1"), failed("u2")];
    const run = (withPipelines: boolean, burstAt: number) => {
      const h = deckHarness({
        keys: [...claudeKeys, ...SLOTS, ...(withPipelines ? [LIVE, ...PIPES] : [])],
        max: 10,
      });
      const ok = { health: "ok" as const, lastAt: T0, error: null };
      const sources = { [GITLAB_SOURCE]: ok, "sessions:win": ok };
      h.d.update(on(units, { sessions: [session("a")], sources }), [], T0);
      ticks(h, T0, burstAt - 250);
      // a session starts waiting: slot, inbox and home change at once
      h.d.update(on(units, { sessions: [waiting("a", burstAt)], sources }), [], burstAt);
      return ticks(h, burstAt, burstAt)[0]?.ids.filter((id) => !isPipe(id)) ?? [];
    };
    // every phase of the rolling second: pipeline frames come in waves of up to one per key
    for (const burstAt of [3_000, 3_250, 3_500, 3_750].map((ms) => T0 + ms)) {
      const base = run(false, burstAt);
      expect(base.length).toBeGreaterThanOrEqual(3);
      expect(run(true, burstAt)).toEqual(base);
    }
  });

  it("pipeline keys stand still when the budget is short and breathe again when it frees up", () => {
    const h = deckHarness({ keys: [...PIPES, ...SLOTS], max: 10 });
    // 10 − reserve 1 − headroom 2 = 7 frames per second; three breathing keys would need 12
    h.d.update(on([old("u0"), old("u1"), old("u2")]), [], T0);
    ticks(h, T0, T0 + 2_000);
    expect(h.sentTo("p0")).toBe(1);
    expect(h.svgOf("p0")).toContain("Failed");
    // two of them are seen: one breathing key needs 4, which fits
    const seen = (id: string) => ({ ...old(id), seen: true });
    h.d.update(on([old("u0"), seen("u1"), seen("u2")]), [], T0 + 2_250);
    ticks(h, T0 + 2_250, T0 + 4_250);
    expect(h.sentTo("p0")).toBeGreaterThanOrEqual(5);
  });

  it("without pipeline keys the Claude keys get the same frames whether GitLab is on or off", () => {
    const run = (state: HubState) => {
      const h = deckHarness({ max: 10 });
      h.d.update(state, [], T0);
      for (let t = T0; t <= T0 + 3_000; t += 250) h.d.tick(t);
      // the status key carries the CI row while GitLab is on (spec §4.4); its frame count does not change
      return h.sends.map((s) => (s.id === STATUS ? { id: s.id, image: "status" } : s));
    };
    const sessions = [waiting("a", T0), waiting("b", T0 - 90_000)];
    expect(run(on([failed("u0"), failed("u1")], { sessions }))).toEqual(
      run(hubState({ sessions })),
    );
  });

  it("the content signature changes when a unit is seen", () => {
    const ctx = {
      now: T0,
      animated: new Set<string>(),
      slotIds: [],
      inbox: { summary: { waiting: 0, top: null, overflow: 0 }, cycle: null },
    } as unknown as Parameters<typeof pipelineTile>[2];
    const unseen = pipelineTile(failed("u1"), on([failed("u1")]), ctx);
    const seenUnit = { ...failed("u1"), seen: true };
    const seen = pipelineTile(seenUnit, on([seenUnit]), ctx);
    expect(contentSignature(seen)).not.toBe(contentSignature(unseen));
    const liveUnseen = pipelinesTile(on([failed("u1")]), ctx);
    const liveSeen = pipelinesTile(on([seenUnit]), ctx);
    expect(contentSignature(liveSeen)).not.toBe(contentSignature(liveUnseen));
  });
});
