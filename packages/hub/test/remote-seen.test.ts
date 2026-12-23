import { describe, expect, it } from "vitest";
import { Hub } from "../src/hub";
import type { RemoteSession } from "../src/remote/api";
import {
  keepRemoteSeen,
  MAX_SEEN,
  parseRemoteSeen,
  type SeenRemote,
  serializeRemoteSeen,
} from "../src/remote/seen";
import { startHub } from "../src/runtime";

const T = 1_000_000_000;
const ID = "session_01A";
const settle = () => new Promise((r) => setTimeout(r, 0));

const done = (over: Partial<RemoteSession> = {}): RemoteSession => ({
  id: ID,
  title: "Secret title",
  status: "idle",
  doneUnread: true,
  quiet: true,
  at: T - 5_000,
  ...over,
});
const asking = (over: Partial<RemoteSession> = {}): RemoteSession =>
  done({ status: "waiting", doneUnread: false, ...over });

const viewOf = (hub: Hub, now: number) =>
  hub.state(now).sessions.find((s) => s.key.sessionId === ID);

function see(hub: Hub, now: number): void {
  const view = viewOf(hub, now);
  if (!view) throw new Error("missing");
  hub.markSeen(view, now);
}

/** A hub that kept its file, and a way to start the next one from it. */
async function kept(file: { text: string | null }) {
  const hub = new Hub();
  const lines: string[] = [];
  let writes = 0;
  await keepRemoteSeen({
    hub,
    ports: {
      load: async () => file.text,
      save: async (text) => {
        writes++;
        file.text = text;
      },
    },
    now: () => T,
    log: (l) => lines.push(l),
  });
  return { hub, lines, writes: () => writes };
}

/** The session was listed and looked at, then the hub restarted. */
async function restarted(session: RemoteSession) {
  const file = { text: null as string | null };
  const before = await kept(file);
  before.hub.ingestRemote([session], T);
  see(before.hub, T);
  await settle();
  return { ...(await kept(file)), file };
}

describe("remote sessions seen before a restart", () => {
  it("a seen Done stays calm", async () => {
    const { hub } = await restarted(done());
    hub.ingestRemote([done()], T + 20_000);
    expect(viewOf(hub, T + 20_000)?.state).toBe("idle");
  });

  it("a seen question stays calm", async () => {
    const { hub } = await restarted(asking());
    hub.ingestRemote([asking()], T + 20_000);
    expect(viewOf(hub, T + 20_000)?.state).toBe("idle");
  });

  it("an unseen Done is raised again", async () => {
    const file = { text: null as string | null };
    (await kept(file)).hub.ingestRemote([done()], T);
    await settle();
    const { hub } = await kept(file);
    hub.ingestRemote([done()], T + 20_000);
    expect(viewOf(hub, T + 20_000)?.state).toBe("done_unseen");
  });

  it("a turn or question that came while the hub was away is loud", async () => {
    const a = await restarted(done());
    a.hub.ingestRemote([done({ at: T + 10_000 })], T + 20_000);
    expect(viewOf(a.hub, T + 20_000)?.state).toBe("done_unseen");
    const b = await restarted(asking());
    b.hub.ingestRemote([asking({ at: T + 10_000 })], T + 20_000);
    expect(viewOf(b.hub, T + 20_000)?.state).toBe("needs_input");
  });

  it("once listed unchanged, a bare last_event_at bump raises nothing, also over the next restart", async () => {
    const { hub, file } = await restarted(done());
    hub.ingestRemote([done()], T + 20_000);
    hub.ingestRemote([done({ at: T + 30_000 })], T + 40_000);
    expect(viewOf(hub, T + 40_000)?.state).toBe("idle");
    await settle();
    const next = await kept(file);
    next.hub.ingestRemote([done({ at: T + 30_000 })], T + 60_000);
    expect(viewOf(next.hub, T + 60_000)?.state).toBe("idle");
  });

  it("a turn that was running at the restart is raised when it is done", async () => {
    const { hub, file } = await restarted(done());
    hub.ingestRemote([done({ status: "busy", doneUnread: false, at: T + 5_000 })], T + 20_000);
    await settle();
    const next = await kept(file);
    next.hub.ingestRemote([done({ at: T + 30_000 })], T + 40_000);
    expect(viewOf(next.hub, T + 40_000)?.state).toBe("done_unseen");
  });

  it("a turn that was running at the restart is raised even if it ends at a quietly moved time", async () => {
    const { hub, file } = await restarted(done());
    const moved = done({ at: T + 5_000 });
    hub.ingestRemote([done()], T + 10_000);
    hub.ingestRemote([moved], T + 20_000);
    await settle();
    hub.ingestRemote([{ ...moved, status: "busy", doneUnread: false }], T + 30_000);
    await settle();
    const next = await kept(file);
    next.hub.ingestRemote([moved], T + 40_000);
    expect(viewOf(next.hub, T + 40_000)?.state).toBe("done_unseen");
  });

  it("a seen question after a seen Done stays calm, the Done after it is raised", async () => {
    const { hub, file } = await restarted(done());
    hub.ingestRemote([asking({ at: T + 10_000 })], T + 20_000);
    see(hub, T + 20_000);
    await settle();
    const next = (await kept(file)).hub;
    next.ingestRemote([asking({ at: T + 10_000 })], T + 40_000);
    expect(viewOf(next, T + 40_000)?.state).toBe("idle");
    next.ingestRemote([done({ at: T + 50_000 })], T + 60_000);
    expect(viewOf(next, T + 60_000)?.state).toBe("done_unseen");
  });

  it("a new turn that is not seen yet leaves the file", async () => {
    const { hub, file } = await restarted(done());
    hub.ingestRemote([done()], T + 20_000);
    hub.ingestRemote([done({ status: "busy", doneUnread: false })], T + 40_000);
    hub.ingestRemote([done({ at: T + 50_000 })], T + 60_000);
    await settle();
    expect(parseRemoteSeen(file.text ?? "")).toEqual([]);
  });
});

describe("remote sessions seen before a long outage of the list", () => {
  const outage = (at: number, length = 300_000) => {
    const hub = new Hub();
    hub.ingestRemote([done()], T);
    see(hub, T);
    hub.tick(T + length - 1_000);
    expect(hub.drainRemovals()).toMatchObject([{ reason: "no_signal_timeout" }]);
    hub.ingestRemote([done({ at })], T + length);
    return viewOf(hub, T + length)?.state;
  };

  it("a seen Done stays calm, a turn that came meanwhile is raised", () => {
    expect(outage(T - 5_000)).toBe("idle");
    expect(outage(T + 100_000)).toBe("done_unseen");
  });

  it("also after a weekend in standby", () => {
    const weekend = 60 * 3_600_000;
    expect(outage(T - 5_000, weekend)).toBe("idle");
    expect(outage(T + 100_000, weekend)).toBe("done_unseen");
  });
});

describe("the file", () => {
  const entry: SeenRemote = { id: ID, kind: "done", at: T };

  it("holds ids and times only and is written only on a change", async () => {
    const { hub, file, writes } = await restarted(done());
    expect(JSON.parse(file.text ?? "")).toEqual({
      v: 1,
      seen: [{ id: ID, kind: "done", at: T - 5_000 }],
    });
    hub.ingestRemote([done()], T + 20_000);
    hub.ingestRemote([done()], T + 40_000);
    await settle();
    expect(writes()).toBe(0);
  });

  it("skips unreadable entries and refuses another form", () => {
    const text = JSON.stringify({
      v: 1,
      seen: [entry, null, { id: 1 }, { ...entry, kind: "x" }, { ...entry, at: "now" }],
    });
    expect(parseRemoteSeen(text)).toEqual([entry]);
    for (const bad of ["", "{", "[]", '{"v":2,"seen":[]}', '{"v":1}'])
      expect(parseRemoteSeen(bad)).toBeNull();
  });

  it("keeps the newest MAX_SEEN entries", () => {
    const many = Array.from({ length: MAX_SEEN + 5 }, (_, i) => ({ ...entry, id: `s${i}`, at: i }));
    const read = parseRemoteSeen(serializeRemoteSeen(many));
    expect(read).toHaveLength(MAX_SEEN);
    expect(read?.some((s) => s.at === MAX_SEEN + 4)).toBe(true);
    expect(read?.some((s) => s.at === 4)).toBe(false);
  });

  it("logs a corrupt file once and runs on", async () => {
    const { hub, lines } = await kept({ text: "{" });
    hub.ingestRemote([done()], T);
    expect(viewOf(hub, T)?.state).toBe("done_unseen");
    expect(lines).toEqual(["remote seen file ignored: unreadable content"]);
  });

  it("startHub loads it before the first remote poll", async () => {
    const running = await startHub({
      port: 0,
      token: "t",
      sources: [],
      usage: null,
      now: () => T,
      remote: {
        ports: {
          readCredentials: async () => ({
            accessToken: "a",
            expiresAt: T + 3_600_000,
          }),
          fetchSessions: async () => ({ kind: "ok", sessions: [done()] }),
        },
      },
      remoteSeen: {
        load: async () => serializeRemoteSeen([{ ...entry, at: T - 5_000 }]),
        save: async () => {},
      },
    });
    try {
      await expect.poll(() => viewOf(running.hub, T)?.state).toBe("idle");
    } finally {
      await running.stop();
    }
  });
});
