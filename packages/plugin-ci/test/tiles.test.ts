import {
  GITLAB_NOT_FOUND,
  GITLAB_TLS_ERROR,
  GITLAB_TOKEN_REJECTED,
  type UnitView,
} from "@vibetribe/pipelines";
import type { PipelineTile } from "@vibetribe/render/pipelines";
import { describe, expect, it } from "vitest";
import {
  type CiState,
  type CiTileContext,
  contentSignature,
  liveTile,
  pipelinesBlocked,
  pipelineTile,
} from "../src/deck/tiles";
import { failed, MIN, on, T0, unit } from "./fixtures";

const withToken = (s: ReturnType<typeof on>, now = T0): CiState => ({ ...s, now, hasToken: true });
const ok = (record: Parameters<typeof on>[1] = {}, view: Parameters<typeof on>[2] = {}) =>
  withToken(on([], { lastAt: T0 - MIN, ...record }, view));
const ctx = (breathes = false): CiTileContext => ({ breathes, timeZone: "UTC" });
const old = (over: Partial<UnitView> = {}) =>
  failed("u", { since: T0 - 3 * MIN - 30_000, ...over });
const asKey = (t: ReturnType<typeof pipelineTile>): PipelineTile => {
  if (t.kind !== "pipeline") throw new Error("expected a pipeline tile");
  return t;
};

describe("CI tiles", () => {
  it("GitLab health frames the live key and the back key alike", () => {
    const health = (s: CiState) => liveTile(false, s, ctx());
    const back = (s: CiState) => liveTile(true, s, ctx());
    expect(health(ok())).toMatchObject({ health: "ok" });
    expect(back(ok())).toEqual({ kind: "back", health: "ok" });
    const stale = ok({ lastAt: T0 - 6 * MIN, error: "network error" });
    expect(health(stale)).toMatchObject({ health: "stale" });
    expect(back(stale)).toEqual({ kind: "back", health: "stale" });
    const tls = ok({ error: GITLAB_TLS_ERROR, lastAt: null });
    expect(health(tls)).toEqual({
      kind: "pipelines",
      top: null,
      others: [],
      overflow: 0,
      health: "missing",
    });
    expect(back(tls)).toEqual({ kind: "back", health: "missing" });
    expect(pipelinesBlocked(tls)).toBe(false);
    expect(health(ok({}, { tokenExpiresAt: T0 + 6 * 86_400_000 }))).toMatchObject({
      health: "stale",
    });
  });

  it("without a token or with a rejected one the keys ask for a token", () => {
    const none: CiState = {
      view: null,
      record: { lastAt: null, error: null },
      now: T0,
      hasToken: false,
    };
    expect(liveTile(false, none, ctx())).toEqual({
      kind: "pipelines",
      top: null,
      others: [],
      overflow: 0,
      note: "Set token",
    });
    expect(pipelineTile(null, none, ctx())).toMatchObject({ note: "Set token" });
    expect(pipelinesBlocked(none)).toBe(true);
    const rejected = ok({ error: GITLAB_TOKEN_REJECTED });
    expect(liveTile(false, rejected, ctx())).toMatchObject({
      note: "Set token",
      health: "missing",
    });
    expect(pipelineTile(old(), rejected, ctx())).toMatchObject({ note: "Set token" });
  });

  it("before the first pass and without projects the live key is an empty ring", () => {
    const first: CiState = {
      view: null,
      record: { lastAt: null, error: null },
      now: T0,
      hasToken: true,
    };
    const empty = { kind: "pipelines", top: null, others: [], overflow: 0 };
    expect(liveTile(false, first, ctx())).toEqual(empty);
    expect(pipelineTile(null, first, ctx())).toEqual({ kind: "empty" });
    expect(liveTile(false, ok({}, { projects: [] }), ctx())).toEqual({ ...empty, health: "ok" });
  });

  it("the live key puts the most urgent unit on top, five more around it and counts the rest", () => {
    const units = [
      old({ id: "a" }),
      ...["running", "manual", "success", "canceled", "running", "running", "success"].map((s, i) =>
        unit(`u${i}`, { state: s as UnitView["state"] }),
      ),
    ];
    const t = liveTile(false, withToken(on(units)), ctx(true));
    if (t.kind !== "pipelines") throw new Error("expected the live tile");
    expect(t.top?.state).toBe("failed");
    expect(t.top?.level).toBeLessThan(1);
    expect(t.others).toEqual(["running", "manual", "success", "canceled", "running"]);
    expect(t.overflow).toBe(2);
    // an unseen failure that may not breathe stands at full level
    expect(liveTile(false, withToken(on(units)), ctx())).toMatchObject({
      top: { state: "failed", level: 1 },
    });
    const seen = liveTile(false, withToken(on([old({ seen: true })])), ctx());
    expect(seen).toMatchObject({ top: { state: "failed" } });
    expect(seen.kind === "pipelines" && seen.top).toEqual({ state: "failed" });
  });

  it("a pipeline key breathes only while its unit may breathe, and stands at full level otherwise", () => {
    const s = withToken(on([old()]));
    expect(pipelineTile(old({ own: true }), s, ctx(true))).toEqual({
      kind: "pipeline",
      project: "shop-api",
      label: "u",
      own: true,
      schedule: false,
      state: "failed",
      fixRunning: false,
      since: "3 min",
      level: expect.any(Number),
      note: null,
    });
    expect(pipelineTile(old(), s, ctx())).toMatchObject({ level: 1 });
    expect(pipelineTile(old({ seen: true }), s, ctx(true))).not.toHaveProperty("level");
    expect(pipelineTile(unit("u"), s, ctx(true))).not.toHaveProperty("level");
    expect(pipelineTile(null, s, ctx())).toEqual({ kind: "empty" });
  });

  it("the pipeline key notes Not found and As of", () => {
    const gone = ok(
      {},
      { projects: [{ id: 1, name: "shop-api", error: GITLAB_NOT_FOUND, lastAt: null }] },
    );
    expect(pipelineTile(old(), gone, ctx())).toMatchObject({ note: "Not found" });
    // T0 is midnight UTC: data 6 min old is "As of 23:54"
    const stale = ok({ lastAt: T0 - 6 * MIN, error: "network error" });
    expect(pipelineTile(old(), stale, ctx())).toMatchObject({ note: "As of 23:54" });
    expect(pipelineTile(old(), ok({ lastAt: T0 - 4 * MIN }), ctx())).toMatchObject({ note: null });
  });

  it("only the keys of the project that stopped answering note As of; the live key turns stale", () => {
    const at = (lastAt: number | null) =>
      ok(
        { lastAt: T0 },
        {
          projects: [
            { id: 1, name: "shop-api", error: lastAt === T0 ? null : "HTTP 500", lastAt },
            { id: 2, name: "lib", error: null, lastAt: T0 },
          ],
        },
      );
    const note = (projectId: number, s: CiState) => pipelineTile(old({ projectId }), s, ctx());
    expect(note(1, at(T0 - 5 * MIN))).toMatchObject({ note: null });
    expect(liveTile(false, at(T0 - 5 * MIN), ctx())).toMatchObject({ health: "ok" });
    const stale = at(T0 - 6 * MIN);
    expect(note(1, stale)).toMatchObject({ note: "As of 23:54" });
    expect(note(2, stale)).toMatchObject({ note: null });
    expect(liveTile(false, stale, ctx())).toMatchObject({ health: "stale" });
    expect(note(1, at(T0))).toMatchObject({ note: null });
  });

  it("the content signature ignores breath and clock but not seen or state", () => {
    const s = withToken(on([old()]));
    const a = asKey(pipelineTile(old(), s, ctx(true)));
    const b = asKey(pipelineTile(old(), withToken(on([old()]), T0 + 1_700), ctx(true)));
    expect(contentSignature({ ...b, since: "4 min" })).toBe(contentSignature(a));
    expect(contentSignature({ ...a, state: "running" })).not.toBe(contentSignature(a));
    const seen = pipelineTile(old({ seen: true }), s, ctx());
    expect(contentSignature(seen)).not.toBe(contentSignature(a));
    const live = liveTile(false, s, ctx(true));
    if (live.kind !== "pipelines") throw new Error("expected the live tile");
    expect(contentSignature({ ...live, top: { state: "failed", level: 0.35 } })).toBe(
      contentSignature({ ...live, top: { state: "failed", level: 1 } }),
    );
    const liveSeen = liveTile(false, withToken(on([old({ seen: true })])), ctx());
    expect(contentSignature(liveSeen)).not.toBe(contentSignature(live));
  });
});
