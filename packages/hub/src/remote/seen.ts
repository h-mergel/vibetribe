import { isFiniteNumber, isObj } from "@vibetribe/protocol";
import { type KeepOptions, keepFile } from "../keep-file";

/** A remote turn or question the user has seen, by the last_event_at it had. */
export interface SeenRemote {
  id: string;
  kind: "done" | "wait";
  at: number;
}

/** Bounds the file: sessions that left the list for good are not removed one by one. */
export const MAX_SEEN = 200;

/** File format version 1: ids and times only, never titles. */
export function serializeRemoteSeen(seen: SeenRemote[]): string {
  const newest = [...seen].sort((a, b) => b.at - a.at).slice(0, MAX_SEEN);
  return JSON.stringify({ v: 1, seen: newest.map(({ id, kind, at }) => ({ id, kind, at })) });
}

/** Untrusted file content; null when it is no readable version-1 file. Bad entries are skipped. */
export function parseRemoteSeen(text: string): SeenRemote[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(raw) || raw.v !== 1 || !Array.isArray(raw.seen)) return null;
  return raw.seen.flatMap((s: unknown): SeenRemote[] =>
    isObj(s) &&
    typeof s.id === "string" &&
    (s.kind === "done" || s.kind === "wait") &&
    isFiniteNumber(s.at)
      ? [{ id: s.id, kind: s.kind, at: s.at }]
      : [],
  );
}

/** What was seen of remote sessions survives a restart. Call it before the first remote listing. */
export function keepRemoteSeen(o: KeepOptions): Promise<void> {
  return keepFile({
    ...o,
    name: "remote seen",
    restore: (text) => {
      const seen = parseRemoteSeen(text);
      if (seen) o.hub.restoreRemoteSeen(seen, o.now());
      return seen && o.now();
    },
    current: () => {
      const text = serializeRemoteSeen(o.hub.remoteSeen());
      return { key: text, text: () => text };
    },
  });
}
