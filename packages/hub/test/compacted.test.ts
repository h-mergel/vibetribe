import { describe, expect, it } from "vitest";
import { keepBackgrounds } from "../src/background/keeper";
import { parseBackgrounds, serializeBackgrounds } from "../src/background/records";
import { Hub } from "../src/hub";
import { parseSessionFile } from "../src/sessions/parse";
import { HOST, hook, info, KEY, savedFile, scan, T } from "./background-fixtures";

const settle = () => new Promise((r) => setTimeout(r, 0));
const MIN = 60_000;
const mark = { key: KEY, at: T - 60 * MIN };
const compacted = (hub: Hub) => hub.state(T).sessions[0]?.compacted;

/** A hub that starts with the given marks in its file. */
function restarted(compactedMarks = [mark]) {
  const hub = new Hub();
  hub.restoreBackgrounds({ savedAt: mark.at, records: [], compacted: compactedMarks }, T);
  return hub;
}

describe("the compacted mark in the file", () => {
  it("round-trips next to the jobs and skips unreadable entries", () => {
    const file = { ...savedFile, compacted: [mark] };
    expect(parseBackgrounds(serializeBackgrounds(file))).toEqual(file);
    const raw = JSON.parse(serializeBackgrounds(file));
    raw.compacted.push(null, { host: "", sessionId: "x", at: 1 }, { host: HOST, sessionId: "y" });
    expect(parseBackgrounds(JSON.stringify(raw))?.compacted).toEqual([mark]);
    raw.compacted = "broken";
    expect(parseBackgrounds(JSON.stringify(raw))).toEqual(savedFile);
  });
});

describe("the compacted mark across a restart", () => {
  it("comes back with the first scan, also after a night with the hub asleep", () => {
    const hub = new Hub();
    const night = { key: KEY, at: T - 12 * 60 * MIN };
    hub.restoreBackgrounds({ savedAt: night.at, records: [], compacted: [night] }, T);
    expect(hub.compactedMarks()).toEqual([night]);
    hub.ingestSnapshot(scan(T));
    expect(compacted(hub)).toBe(true);
    expect(hub.compactedMarks()).toEqual([night]);
  });

  it("is dropped when the session is gone or busy", () => {
    const gone = restarted();
    gone.ingestSnapshot(scan(T, []));
    expect(gone.compactedMarks()).toEqual([]);
    const busy = restarted();
    busy.ingestSnapshot(scan(T, [{ ...info, status: "busy" }]));
    expect(busy.compactedMarks()).toEqual([]);
  });

  it("waits for the scan of its own host", () => {
    const hub = restarted();
    hub.ingestSnapshot({ ...scan(T, []), host: "win", hostKind: "windows" });
    expect(hub.compactedMarks()).toEqual([mark]);
  });

  it("is dropped when a turn ran while the hub was gone", () => {
    const hub = restarted();
    hub.ingestSnapshot(scan(T, [{ ...info, statusAt: mark.at + 11 * MIN }]));
    expect(compacted(hub)).toBeUndefined();
  });

  it("stays when the file only changed around the compaction itself", () => {
    const hub = restarted();
    hub.ingestSnapshot(scan(T, [{ ...info, statusAt: mark.at + MIN }]));
    expect(compacted(hub)).toBe(true);
  });

  it("is dropped when a turn starts before the first scan", () => {
    const hub = restarted();
    hub.ingest(hook("UserPromptSubmit"), T);
    hub.ingest(hook("Stop", []), T + 1);
    hub.ingestSnapshot(scan(T + 2));
    expect(compacted(hub)).toBeUndefined();
  });
});

describe("keepBackgrounds with compacted sessions", () => {
  it("saves a new mark and its end, ids and time only", async () => {
    const hub = new Hub();
    const saves: string[] = [];
    await keepBackgrounds({
      hub,
      ports: { load: async () => null, save: async (text) => void saves.push(text) },
      now: () => T,
      log: () => {},
    });
    hub.ingestSnapshot(scan(T));
    hub.ingest(hook("PreCompact"), T);
    await settle();
    hub.ingest(hook("UserPromptSubmit"), T + 1);
    await settle();
    expect(saves.map((w) => JSON.parse(w))).toEqual([
      { v: 1, savedAt: T, sessions: [], compacted: [{ host: HOST, sessionId: "s1", at: T }] },
      { v: 1, savedAt: T, sessions: [] },
    ]);
  });
});

describe("the compaction log line", () => {
  it("names host, session id and whether a turn was running", () => {
    const lines: string[] = [];
    const hub = new Hub({ log: (l) => lines.push(l) });
    hub.ingest(hook("PreCompact"), T);
    hub.ingest(hook("UserPromptSubmit"), T + 1);
    hub.ingest(hook("PreCompact"), T + 2);
    expect(lines).toEqual([
      `compacted: ${HOST} s1 in the background`,
      `compacted: ${HOST} s1 during a turn`,
    ]);
  });
});

describe("the session file's status time", () => {
  it("is read when it is a number", () => {
    const text = (statusUpdatedAt: unknown) =>
      JSON.stringify({ sessionId: "s1", pid: 7, status: "idle", statusUpdatedAt });
    expect(parseSessionFile(text(123))?.info.statusAt).toBe(123);
    expect(parseSessionFile(text("123"))?.info.statusAt).toBeUndefined();
  });
});
