import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSetup, type OpencodeContext } from "../src/opencode/attach";

const host = { os: "windows", distro: null, hostname: "pc" } as const;

/** An opencode server: every attached plugin copy receives every event. */
function server() {
  const readers = new Set<(e: unknown) => void>();
  async function* subscribe(o: { signal: AbortSignal }) {
    const queue: unknown[] = [];
    let wake = () => {};
    const read = (e: unknown) => {
      queue.push(e);
      wake();
    };
    readers.add(read);
    o.signal.addEventListener("abort", () => wake());
    try {
      while (!o.signal.aborted) {
        if (queue.length > 0) yield queue.shift();
        else
          await new Promise<void>((r) => {
            wake = r;
          });
      }
    } finally {
      readers.delete(read);
    }
  }
  const ctx = (): OpencodeContext => ({
    event: { subscribe },
    session: {
      get: async ({ sessionID }) => ({ id: sessionID, title: "T", location: { directory: "/w" } }),
    },
  });
  const emit = async (type: string, data: unknown) => {
    for (const r of readers) r({ type, data });
    await vi.advanceTimersByTimeAsync(1);
  };
  return { ctx, emit };
}

// biome-ignore lint/suspicious/noExplicitAny: the posted JSON as the hub receives it
type Posted = any;

function plugin(on: typeof host | null = host) {
  const posts: Posted[] = [];
  const setup = createSetup({
    host: on,
    instance: "p1",
    post: async (path, body) => {
      posts.push({ path, ...(body as object) });
      return true;
    },
  });
  const events = () =>
    posts
      .filter((p) => !p.replay)
      .flatMap((p) => p.items.flatMap((i: Posted) => i.events.map((e: Posted) => e.type)));
  return { setup, posts, events };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the opencode plugin", () => {
  it("posts one envelope per event", async () => {
    const s = server();
    const p = plugin();
    p.setup(s.ctx());
    await vi.advanceTimersByTimeAsync(1);
    await s.emit("session.execution.started", { sessionID: "ses_1" });
    expect(p.posts).toEqual([
      {
        path: "/v1/opencode",
        v: 1,
        kind: "opencode",
        source: { host: "win", os: "windows", distro: null, entrypoint: null },
        instance: "p1",
        replay: false,
        items: [
          {
            session: { id: "ses_1", cwd: "/w", title: "T" },
            events: [{ type: "started", id: null }],
          },
        ],
      },
    ]);
  });

  it("loaded for several projects reports each event once, also after the first one unloads", async () => {
    const s = server();
    const p = plugin();
    const unload = p.setup(s.ctx());
    p.setup(s.ctx());
    await vi.advanceTimersByTimeAsync(1);
    await s.emit("session.execution.started", { sessionID: "ses_1" });
    expect(p.events()).toEqual(["started"]);
    unload();
    await s.emit("session.execution.succeeded", { sessionID: "ses_1" });
    expect(p.events()).toEqual(["started", "done"]);
  });

  it("keeps saying it is alive after its projects unloaded, with what is open", async () => {
    const s = server();
    const p = plugin();
    const unload = p.setup(s.ctx());
    await vi.advanceTimersByTimeAsync(20_000);
    expect(p.posts).toEqual([]);
    await s.emit("session.execution.started", { sessionID: "ses_1" });
    unload();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(p.posts.at(-1)).toMatchObject({ replay: true, items: [{ session: { id: "ses_1" } }] });
  });

  it("subscribes again when the event stream breaks", async () => {
    const p = plugin();
    let calls = 0;
    p.setup({
      event: {
        subscribe: () => {
          calls += 1;
          throw new Error("slow consumer");
        },
      },
      session: { get: async () => null },
    });
    await vi.advanceTimersByTimeAsync(5_500);
    expect(calls).toBeGreaterThan(2);
  });

  it("a session lookup that hangs holds the events up only briefly", async () => {
    const s = server();
    const p = plugin();
    p.setup({ ...s.ctx(), session: { get: () => new Promise(() => {}) } });
    await vi.advanceTimersByTimeAsync(1);
    await s.emit("session.execution.started", { sessionID: "ses_1" });
    await vi.advanceTimersByTimeAsync(2_500);
    expect(p.events()).toEqual(["started"]);
  });

  it("does nothing on an unsupported host", async () => {
    const p = plugin(null);
    const subscribe = vi.fn();
    p.setup({ event: { subscribe }, session: { get: async () => null } });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(subscribe).not.toHaveBeenCalled();
  });
});
