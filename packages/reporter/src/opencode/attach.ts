import {
  hostId,
  isObj,
  MAX_ITEMS,
  type OpencodeEnvelope,
  type OpencodeItem,
  PROTOCOL_VERSION,
} from "@vibetribe/protocol";
import type { HostInfo } from "../host";
import type { Post } from "../send";
import { type Lookup, OpencodeTracker, sessionInfo, TRACKED_EVENTS } from "./tracker";

/** The part of opencode's plugin context VibeTribe uses. */
export interface OpencodeContext {
  event: {
    subscribe(o: { types: readonly string[]; signal: AbortSignal }): AsyncIterable<unknown>;
  };
  session: { get(o: { sessionID: string }): Promise<unknown> };
}

const ALIVE_MS = 10_000;
const RESUBSCRIBE_MS = 1_000;
const LOOKUP_MS = 2_000;
/** posts waiting for the hub; more are dropped */
const MAX_QUEUE = 200;

/** No timer of ours may keep opencode running. */
const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms).unref();
  });

function lookupIn(ctx: OpencodeContext): Lookup {
  return async (sessionID) => {
    try {
      const late = pause(LOOKUP_MS).then(() => null);
      return sessionInfo(await Promise.race([ctx.session.get({ sessionID }), late]));
    } catch {
      return null;
    }
  };
}

/**
 * One reporter per opencode process. opencode loads a plugin once per open project and gives each
 * copy every event of the process, so only the first attached copy reports. The sign of life
 * belongs to the process: opencode may unload all copies while it keeps running.
 */
export function createSetup(d: {
  /** null: not a supported host, nothing is reported */
  host: HostInfo | null;
  /** names this process */
  instance: string;
  post: Post;
}): (ctx: OpencodeContext) => () => void {
  const { host } = d;
  if (host === null) return () => () => {};
  const attached = new Set<object>();
  let waiting = 0;
  let last: Promise<unknown> = Promise.resolve();
  let alive: NodeJS.Timeout | null = null;

  const send = (replay: boolean, items: OpencodeItem[]): void => {
    if (waiting >= MAX_QUEUE) return;
    const body: OpencodeEnvelope = {
      v: PROTOCOL_VERSION,
      kind: "opencode",
      source: {
        host: hostId(host.os, host.distro, host.hostname),
        os: host.os,
        distro: host.distro,
        entrypoint: null,
      },
      instance: d.instance,
      replay,
      items,
    };
    waiting += 1;
    // one after the other: the hub must see the events in order
    last = last
      .then(() => d.post("/v1/opencode", body))
      .catch(() => false)
      .finally(() => {
        waiting -= 1;
      });
  };
  const tracker = new OpencodeTracker((session, event) => {
    send(false, [{ session, events: [event] }]);
    if (alive === null) {
      alive = setInterval(() => send(true, tracker.open().slice(0, MAX_ITEMS)), ALIVE_MS);
      alive.unref();
    }
  });

  return (ctx) => {
    const me = {};
    attached.add(me);
    const stop = new AbortController();
    const lookup = lookupIn(ctx);
    const read = async (): Promise<void> => {
      while (!stop.signal.aborted) {
        try {
          const stream = ctx.event.subscribe({ types: TRACKED_EVENTS, signal: stop.signal });
          for await (const e of stream) {
            if (stop.signal.aborted) return;
            if (!isObj(e) || typeof e.type !== "string") continue;
            const [first] = attached;
            if (first === me) await tracker.handle(e.type, e.data, lookup);
          }
        } catch {
          // opencode drops a slow reader: start over
        }
        if (!stop.signal.aborted) await pause(RESUBSCRIBE_MS);
      }
    };
    void read();
    return () => {
      attached.delete(me);
      stop.abort();
    };
  };
}
