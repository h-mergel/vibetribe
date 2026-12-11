import { describe, expect, it } from "vitest";
import { SessionStore } from "../src/store";
import type { CoreEvent, SessionKey } from "../src/types";
import { type EventInput, file } from "./helpers";

const KEY: SessionKey = { host: "opencode:win", sessionId: "ses_1" };
const MIN = 60_000;

function oc(e: EventInput, over: Partial<CoreEvent> = {}): CoreEvent {
  return {
    key: KEY,
    hostKind: "windows",
    agent: "opencode",
    instance: "p1",
    cwd: "C:\\work\\atlas",
    ...e,
    ...over,
  } as CoreEvent;
}
const prompt = (at: number, over: Partial<CoreEvent> = {}) =>
  oc({ type: "prompt_submit", at, auto: false }, over);

/** Ticks every second as the hub does, with the process reporting alive every 10 s. */
function run(store: SessionStore, from: number, to: number, alive = true) {
  const removed = [];
  for (let t = from; t <= to; t += 1_000) {
    if (alive && (t - from) % 10_000 === 0) store.alive("p1", t);
    removed.push(...store.tick(t));
  }
  return removed;
}

describe("opencode sessions", () => {
  it("show where they run, and their folder until they have a title", () => {
    const store = new SessionStore();
    store.apply(prompt(0));
    expect(store.view(0)[0]).toMatchObject({
      agent: "opencode",
      badge: "WIN",
      title: "atlas",
      state: "working",
    });
    store.apply(oc({ type: "renamed", at: 1, title: "Fix the build" }));
    expect(store.view(1)[0]?.title).toBe("Fix the build");
  });

  it("without title and folder say opencode", () => {
    const store = new SessionStore();
    store.apply(prompt(0, { cwd: "" }));
    expect(store.view(0)[0]?.title).toBe("opencode");
  });

  it("are never created by a title or an interruption", () => {
    const store = new SessionStore();
    store.apply(oc({ type: "renamed", at: 1, title: "Old one" }));
    store.apply(oc({ type: "interrupted", at: 2 }));
    expect(store.view(2)).toEqual([]);
  });

  it("an interruption ends the turn and its waits without an alarm", () => {
    const store = new SessionStore();
    store.apply(prompt(0));
    store.apply(oc({ type: "wait_start", at: 1, reason: "permission", waitId: "per_1" }));
    expect(store.view(1)[0]?.state).toBe("needs_permission");
    store.apply(oc({ type: "interrupted", at: 2 }));
    expect(store.view(2)[0]?.state).toBe("idle");
  });

  it("survive the scan of Claude Code's sessions on the same machine", () => {
    const store = new SessionStore();
    store.apply(prompt(0));
    const gone = store.applySnapshot({
      host: "win",
      hostKind: "windows",
      at: 60_000,
      sessions: [file({ sessionId: "c1" })],
    });
    expect(gone).toEqual([]);
    expect(store.view(60_000)).toHaveLength(2);
  });

  it("leave 30 min after they were seen, not while the result is unseen", () => {
    const store = new SessionStore();
    store.apply(prompt(0));
    store.apply(oc({ type: "stop", at: 1_000, background: null }));
    expect(run(store, 1_000, 120 * MIN)).toEqual([]);
    expect(store.view(120 * MIN)[0]?.state).toBe("done_unseen");
    store.apply(oc({ type: "seen", at: 120 * MIN }));
    expect(run(store, 120 * MIN, 149 * MIN)).toEqual([]);
    expect(run(store, 149 * MIN + 1_000, 151 * MIN)).toMatchObject([{ id: "opencode:win/ses_1" }]);
  });

  it.each<[string, CoreEvent[]]>([
    ["working", [prompt(0)]],
    [
      "waiting for a permission, also once seen",
      [
        prompt(0),
        oc({ type: "wait_start", at: 1, reason: "permission", waitId: "per_1" }),
        oc({ type: "seen", at: 2 }),
      ],
    ],
    ["throttled", [prompt(0), oc({ type: "throttle_start", at: 1 })]],
  ])("stay while %s", (_name, events) => {
    const store = new SessionStore();
    for (const e of events) store.apply(e);
    expect(run(store, 0, 90 * MIN)).toEqual([]);
  });

  it("leave when their opencode process goes silent, and come back with its next event", () => {
    const store = new SessionStore();
    store.apply(prompt(0));
    expect(run(store, 0, 34_000, false)).toEqual([]);
    expect(run(store, 35_000, 36_000, false)).toMatchObject([{ reason: "agent_gone" }]);
    store.apply(prompt(37_000));
    expect(store.view(37_000)).toHaveLength(1);
  });

  it("stay over a sleep of the computer: silence counts only while the hub itself ran", () => {
    const store = new SessionStore();
    store.apply(prompt(0));
    run(store, 0, 10_000);
    expect(store.tick(8 * 60 * MIN)).toEqual([]);
    expect(run(store, 8 * 60 * MIN, 8 * 60 * MIN + 30_000)).toEqual([]);
  });

  it("follow a session into another opencode process", () => {
    const store = new SessionStore();
    store.apply(prompt(0, { instance: "old" }));
    store.apply(prompt(5_000));
    expect(run(store, 6_000, 120_000)).toEqual([]);
  });
});
