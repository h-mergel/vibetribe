import type { HostSnapshot, SessionFileInfo } from "@vibetribe/core";
import type { RemoteSession } from "./api";
import { REMOTE_HOST } from "./names";
import type { SeenRemote } from "./seen";

/** How long a raised turn is remembered after its session was last listed. */
export const TURN_MEMORY_MS = 24 * 3_600_000;

/** What one remote listing means for the store, in the order the hub applies it. */
export interface RemoteBatch {
  /** every shown session with its own time; applied first, so an episode starts at last_event_at */
  deltas: { at: number; info: SessionFileInfo }[];
  /** the complete remote listing: a session missing from it is removed */
  snapshot: HostSnapshot;
  /** sessions with a turn to raise as done + unread: a stop at their time starts done_unseen */
  finished: { sessionId: string; at: number }[];
  /** sessions read elsewhere: they were done + unread and are idle and read now */
  read: string[];
}

/** A remote session as the store sees a session file: no pid, no cwd, the title as its name. */
export function remoteFileInfo(s: RemoteSession): SessionFileInfo {
  return {
    sessionId: s.id,
    pid: null,
    cwd: "",
    entrypoint: null,
    name: s.title,
    hostSessionId: null,
    bridgeSessionId: s.id,
    status: s.status,
    waitingFor: s.status === "waiting" ? "input needed" : null,
  };
}

interface Turn {
  /** last_event_at of the raised turn; null = unknown (then `reopened` alone decides) */
  at: number | null;
  /** last_event_at when last listed done + unread: it also moves quietly, without a new turn */
  latest: number | null;
  /** seen on the deck or read elsewhere */
  acked: boolean;
  /**
   * a listing showed the session without done + unread since the turn was raised (busy, waiting
   * or read): only then can a later done + unread be a new turn
   */
  reopened: boolean;
  /**
   * seen before a restart or an outage of the list, and not listed since: work in between went
   * unobserved, so a changed last_event_at alone is a new turn
   */
  gap: boolean;
  listedAt: number;
}

/** A waiting session the user has looked at: calm while the list shows this same wait. */
interface Look {
  /** last_event_at of the wait; null = unknown (then only leaving the wait ends the look) */
  at: number | null;
  listedAt: number;
}

/**
 * Turns successive listings into store input. It remembers the last raised done + unread turn per
 * session by its last_event_at, also while the session is missing from the list (up to
 * TURN_MEMORY_MS): a turn is raised once, a seen turn is not raised again after a disconnect
 * flap, and an unseen turn is raised again when its session had to be re-created. A new turn
 * needs evidence (probe J2b: last_event_at also moves quietly on idle sessions): a
 * changed last_event_at counts only after some listing showed the session without done + unread
 * (busy, waiting or read). Without last_event_at that evidence alone decides.
 *
 * A waiting session with a quiet worker that the user has looked at goes to the store as idle
 * until the list shows something new (`#calm`); with a running worker it stays loud. The look is
 * kept over gaps in the list, like a raised turn. `seen` and `restore` carry both over a restart.
 */
export class RemoteTracker {
  readonly #turns = new Map<string, Turn>();
  readonly #looks = new Map<string, Look>();
  /** ids that were done + unread or waiting in the last listing: idle now means read */
  #previousAlarm = new Set<string>();
  /** the sessions a look can calm: loud, waiting and quiet in the last listing, by last_event_at */
  #waiting = new Map<string, number | null>();

  /**
   * `exclude`: bridge ids a local session shows (local wins). `present`: remote session ids the
   * store holds right now (before this batch).
   */
  plan(
    sessions: RemoteSession[],
    exclude: ReadonlySet<string>,
    present: ReadonlySet<string>,
    now: number,
  ): RemoteBatch {
    const shown: RemoteSession[] = [];
    const ids = new Set<string>();
    for (const s of sessions) {
      if (exclude.has(s.id) || ids.has(s.id)) continue;
      ids.add(s.id);
      shown.push(this.#calm(s, now));
    }
    // after #calm: a gap in the polls alone (a sleeping laptop) does not end the look of a listed session
    for (const [id, look] of this.#looks)
      if (now - look.listedAt > TURN_MEMORY_MS) this.#looks.delete(id);
    // the server clock may run ahead of ours: an episode never starts in the future
    const atOf = (s: RemoteSession): number => (s.at === null ? now : Math.min(s.at, now));
    const finished: RemoteBatch["finished"] = [];
    const read: string[] = [];
    const alarm = new Set<string>();
    this.#waiting = new Map();
    for (const s of shown) {
      const turn = this.#turns.get(s.id);
      if (turn) turn.listedAt = now;
      if (s.doneUnread) {
        alarm.add(s.id);
        const newTurn =
          turn === undefined ||
          (turn.reopened && (s.at === null || turn.at !== s.at)) ||
          (turn.gap && (s.at === null || turn.latest !== s.at));
        const lost = turn !== undefined && !turn.acked && !present.has(s.id);
        if (newTurn || lost) {
          finished.push({ sessionId: s.id, at: atOf(s) });
          this.#turns.set(s.id, {
            at: s.at,
            latest: s.at,
            acked: false,
            reopened: false,
            gap: false,
            listedAt: now,
          });
        } else {
          turn.gap = false;
          turn.latest = s.at;
        }
        continue;
      }
      if (turn) turn.reopened = true;
      if (s.status === "waiting") {
        alarm.add(s.id);
        if (s.quiet) this.#waiting.set(s.id, s.at);
      } else if (s.status === "idle" && this.#previousAlarm.has(s.id)) {
        // only an idle session counts as read: a new wait or turn must not inherit "seen"
        read.push(s.id);
        if (turn) turn.acked = true;
      }
    }
    // after the loop, as for looks: a gap in the polls alone does not end the memory of a listed turn
    for (const [id, turn] of this.#turns)
      if (now - turn.listedAt > TURN_MEMORY_MS) this.#turns.delete(id);
    this.#previousAlarm = alarm;
    const deltas = shown.map((s) => ({ at: atOf(s), info: remoteFileInfo(s) }));
    return {
      deltas,
      snapshot: {
        host: REMOTE_HOST,
        hostKind: "remote",
        at: now,
        sessions: deltas.map((d) => d.info),
      },
      finished,
      read,
    };
  }

  /**
   * The user looked at the session: its raised turn is seen. True when that calms a wait of the
   * last listing; the caller plans that listing again to show it at once.
   */
  ack(id: string, now: number): boolean {
    const turn = this.#turns.get(id);
    if (turn) turn.acked = true;
    const at = this.#waiting.get(id);
    if (at === undefined) return false;
    this.#looks.set(id, { at, listedAt: now });
    return true;
  }

  /**
   * The store dropped the session (no signal for too long): an unseen turn is raised again. What
   * was seen stays seen: an outage of the list is nothing new.
   */
  forget(id: string): void {
    const turn = this.#turns.get(id);
    if (turn?.acked) turn.gap = true;
    else this.#turns.delete(id);
    this.#previousAlarm.delete(id);
    this.#waiting.delete(id);
  }

  /** What to save. Without last_event_at nothing could tell a new turn after the restart. */
  seen(): SeenRemote[] {
    const out: SeenRemote[] = [];
    for (const [id, t] of this.#turns) {
      const at = t.reopened ? t.at : t.latest;
      if (t.acked && at !== null) out.push({ id, kind: "done", at });
    }
    for (const [id, l] of this.#looks) if (l.at !== null) out.push({ id, kind: "wait", at: l.at });
    return out;
  }

  /** Takes what an earlier hub had saved; call it before the first `plan`. */
  restore(seen: SeenRemote[], now: number): void {
    for (const { id, kind, at } of seen)
      if (kind === "wait") this.#looks.set(id, { at, listedAt: now });
      else
        this.#turns.set(id, {
          at,
          latest: at,
          acked: true,
          reopened: false,
          gap: true,
          listedAt: now,
        });
  }

  /** The session as the store should see it: idle while it is the wait the user looked at. */
  #calm(s: RemoteSession, now: number): RemoteSession {
    const look = this.#looks.get(s.id);
    if (!look) return s;
    if (s.status === "waiting" && s.quiet && s.at === look.at) {
      look.listedAt = now;
      return { ...s, status: "idle" };
    }
    this.#looks.delete(s.id);
    return s;
  }
}
