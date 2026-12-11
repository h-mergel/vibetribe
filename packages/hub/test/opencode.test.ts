import type { OpencodeEnvelope, OpencodeEvent } from "@vibetribe/protocol";
import { describe, expect, it } from "vitest";
import { Hub } from "../src/hub";

function env(
  events: OpencodeEvent[],
  over: Partial<OpencodeEnvelope> = {},
  title: string | null = null,
): OpencodeEnvelope {
  return {
    v: 1,
    kind: "opencode",
    source: { host: "win", os: "windows", distro: null, entrypoint: null },
    instance: "p1",
    replay: false,
    items: [{ session: { id: "ses_1", cwd: "C:\\w\\atlas", title }, events }],
    ...over,
  };
}
const ev = (type: OpencodeEvent["type"], id?: string): OpencodeEvent => ({ type, id: id ?? null });
const shown = (hub: Hub, at: number) => hub.state(at).sessions[0];

describe("opencode events", () => {
  it.each([
    ["working", [ev("started")]],
    ["needs_permission", [ev("started"), ev("permission", "per_1")]],
    ["needs_input", [ev("started"), ev("input", "frm_1")]],
    ["working", [ev("started"), ev("permission", "per_1"), ev("answered", "per_1")]],
    ["done_unseen", [ev("started"), ev("done")]],
    ["error", [ev("started"), ev("failed", "invalid_request")]],
    ["throttled", [ev("started"), ev("failed", "rate_limit")]],
    ["throttled", [ev("started"), ev("throttled")]],
    ["working", [ev("started"), ev("throttled"), ev("resumed")]],
    ["idle", [ev("started"), ev("permission", "per_1"), ev("interrupted")]],
  ])("show %s after %j", (state, events) => {
    const hub = new Hub();
    hub.ingest(env(events), 1_000);
    expect(shown(hub, 1_000)).toMatchObject({
      id: "opencode:win/ses_1",
      agent: "opencode",
      badge: "WIN",
      title: "atlas",
      state,
    });
  });

  it("show the running tool and take the title, also with the first event", () => {
    const hub = new Hub();
    hub.ingest(env([ev("started"), ev("tool", "shell")], {}, "First"), 1_000);
    expect(shown(hub, 1_000)).toMatchObject({ detail: "shell", title: "First" });
    hub.ingest(env([ev("titled")], {}, "Fix the build"), 2_000);
    expect(shown(hub, 2_000)).toMatchObject({ detail: "shell", title: "Fix the build" });
  });

  it("a deleted session leaves", () => {
    const hub = new Hub();
    hub.ingest(env([ev("started")]), 1_000);
    hub.ingest(env([ev("ended")], {}, "Title"), 2_000);
    expect(hub.state(2_000).sessions).toEqual([]);
    expect(hub.drainRemovals()).toHaveLength(1);
  });

  it("a replay restores only sessions the hub does not know", () => {
    const hub = new Hub();
    const replay = env([ev("started"), ev("permission", "per_1")], { replay: true });
    hub.ingest(replay, 1_000);
    expect(shown(hub, 1_000)?.state).toBe("needs_permission");
    hub.ingest(env([ev("answered", "per_1")]), 2_000);
    hub.ingest(replay, 3_000);
    expect(shown(hub, 3_000)?.state).toBe("working");
  });

  it("a replay is the sign of life that keeps the process's sessions", () => {
    const hub = new Hub();
    hub.ingest(env([ev("started")]), 0);
    for (let t = 1_000; t <= 120_000; t += 1_000) {
      if (t % 10_000 === 0) hub.ingest(env([], { replay: true, items: [] }), t);
      hub.tick(t);
    }
    expect(hub.state(120_000).sessions).toHaveLength(1);
    for (let t = 121_000; t <= 170_000; t += 1_000) hub.tick(t);
    expect(hub.state(170_000).sessions).toEqual([]);
  });
});
