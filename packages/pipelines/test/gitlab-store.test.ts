import { describe, expect, it } from "vitest";
import { emptyPipelineMemory, PipelineStore } from "../src/gitlab/store";
import type { PipelineInfo, ProjectInfo } from "../src/gitlab/types";
import { type UnitView, unitKeyOf } from "../src/gitlab/unit";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 5, 9);

const app: ProjectInfo = { id: 7, name: "app", path: "acme/app", defaultBranch: "main" };
const ANSWERED: ReadonlySet<number> = new Set([app.id]);
const ORIGIN = "https://gl.example.com";

function pl(id: number, o: Partial<PipelineInfo> = {}): PipelineInfo {
  return {
    id,
    projectId: 7,
    ref: "main",
    status: "success",
    source: "push",
    webUrl: `https://gl.example.com/acme/app/-/pipelines/${id}`,
    updatedAt: T0,
    finishedAt: T0,
    username: "someone",
    ...o,
  };
}

const own = (id: number, ref: string, o: Partial<PipelineInfo> = {}) =>
  pl(id, { ref, username: "h2k", ...o });

function store(): PipelineStore {
  const s = new PipelineStore(ORIGIN);
  s.addProjects([app]);
  return s;
}

const feed = (s: PipelineStore, list: PipelineInfo[], now = T0) =>
  s.ingest(7, list, { me: "h2k", now });

function only(s: PipelineStore, now: number): UnitView {
  const v = s.views(now);
  expect(v).toHaveLength(1);
  return v[0] as UnitView;
}

describe("unitKeyOf and units", () => {
  it("groups the three MR ref kinds into one unit and keeps schedules apart", () => {
    for (const kind of ["head", "merge", "train"]) {
      expect(unitKeyOf(pl(1, { ref: `refs/merge-requests/42/${kind}` }), "main")).toEqual({
        id: "7:mr42",
        label: "!42",
        schedule: false,
        mr: 42,
        branch: null,
      });
    }
    expect(unitKeyOf(pl(2), "main")).toEqual({
      id: "7:b:main",
      label: "main",
      schedule: false,
      mr: null,
      branch: "main",
    });
    expect(unitKeyOf(pl(3, { source: "schedule" }), "main")).toEqual({
      id: "7:b:main:schedule",
      label: "main",
      schedule: true,
      mr: null,
      branch: "main",
    });

    const s = store();
    feed(s, [
      own(10, "refs/merge-requests/42/head", { status: "failed" }),
      own(11, "refs/merge-requests/42/merge", { status: "running", finishedAt: null }),
      own(12, "refs/merge-requests/42/train", { status: "running", finishedAt: null }),
    ]);
    const v = only(s, T0);
    expect(v).toMatchObject({ id: "7:mr42", label: "!42", own: true, main: false });
    expect(v.target.pipelineId).toBe(10);

    feed(s, [pl(20, { status: "failed" }), pl(21, { source: "schedule" })]);
    const ids = s.views(T0).map((u) => u.id);
    expect(ids).toEqual(expect.arrayContaining(["7:b:main", "7:b:main:schedule"]));
    expect(s.views(T0).find((u) => u.id === "7:b:main:schedule")?.schedule).toBe(true);
  });

  it("ignores tags and child pipelines", () => {
    expect(unitKeyOf(pl(1, { ref: "refs/tags/v1.0" }), "main")).toBeNull();
    expect(unitKeyOf(pl(2, { source: "parent_pipeline" }), "main")).toBeNull();
    expect(unitKeyOf(pl(3, { source: "pipeline" }), "main")).toBeNull();

    const s = store();
    feed(s, [
      own(1, "refs/tags/v1.0", { status: "failed" }),
      pl(2, { source: "parent_pipeline", status: "failed" }),
      own(3, "feature", { source: "pipeline", status: "failed" }),
    ]);
    expect(s.views(T0)).toEqual([]);
  });

  it("tracks only the main branch and own pipelines; own ones on main count as main", () => {
    const s = store();
    feed(s, [pl(1, { ref: "feature", status: "failed" }), own(2, "main", { status: "failed" })]);
    expect(only(s, T0)).toMatchObject({ id: "7:b:main", main: true, own: false });
  });
});

describe("red until green", () => {
  it("a failure breathes until seen and stays red until a newer success", () => {
    const s = store();
    feed(s, [pl(10, { status: "failed", finishedAt: T0 })]);
    let v = only(s, T0);
    expect(v).toMatchObject({
      id: "7:b:main",
      projectId: 7,
      projectName: "app",
      label: "main",
      main: true,
      own: false,
      schedule: false,
      state: "failed",
      fixRunning: false,
      seen: false,
      since: T0,
      target: { projectId: 7, pipelineId: 10, webUrl: pl(10).webUrl, failed: true },
    });

    s.markSeen("7:b:main", T0 + MIN);
    v = only(s, T0 + MIN);
    expect(v).toMatchObject({ state: "failed", seen: true, since: T0 });

    feed(s, [pl(9, { status: "success", finishedAt: T0 + 2 * MIN })], T0 + 2 * MIN);
    expect(only(s, T0 + 2 * MIN).state).toBe("failed");

    feed(s, [pl(11, { status: "success", finishedAt: T0 + HOUR })], T0 + HOUR);
    v = only(s, T0 + HOUR);
    expect(v).toMatchObject({
      state: "success",
      fixRunning: false,
      since: T0 + HOUR,
      target: { pipelineId: 11, failed: false },
    });
    expect(s.redsToRefresh()).toEqual([]);
  });

  it("a newer running pipeline shows fix running and keeps the failed target", () => {
    const s = store();
    feed(s, [pl(10, { status: "failed" })]);
    expect(s.wantsFast()).toBe(false);
    feed(s, [pl(11, { status: "running", finishedAt: null, updatedAt: T0 + MIN })], T0 + MIN);
    const v = only(s, T0 + MIN);
    expect(v).toMatchObject({
      state: "failed",
      fixRunning: true,
      seen: false,
      since: T0,
      target: { pipelineId: 10, failed: true },
    });
    expect(s.wantsFast()).toBe(true);
    expect(s.redsToRefresh()).toEqual([{ projectId: 7, pipelineId: 10 }]);
  });

  it("a newer failure replaces the target and is unseen again", () => {
    const s = store();
    feed(s, [pl(10, { status: "failed", finishedAt: T0 })]);
    s.markSeen("7:b:main", T0 + MIN);
    feed(s, [pl(11, { status: "failed", finishedAt: T0 + HOUR })], T0 + HOUR);
    expect(only(s, T0 + HOUR)).toMatchObject({
      state: "failed",
      fixRunning: false,
      seen: false,
      since: T0 + HOUR,
      target: { pipelineId: 11, webUrl: pl(11).webUrl, failed: true },
    });
  });

  it("a failed retry of the same pipeline breathes again", () => {
    const s = store();
    feed(s, [pl(10, { status: "failed", finishedAt: T0 })]);
    s.markSeen("7:b:main", T0 + MIN);

    const retry = pl(10, { status: "running", finishedAt: null, updatedAt: T0 + 2 * MIN });
    feed(s, [retry], T0 + 2 * MIN);
    expect(only(s, T0 + 2 * MIN)).toMatchObject({
      state: "failed",
      fixRunning: true,
      seen: true,
      target: { pipelineId: 10 },
    });
    expect(s.wantsFast()).toBe(true);

    feed(s, [pl(10, { status: "failed", finishedAt: T0 + 9 * MIN })], T0 + 9 * MIN);
    expect(only(s, T0 + 9 * MIN)).toMatchObject({
      state: "failed",
      fixRunning: false,
      seen: false,
      since: T0 + 9 * MIN,
      target: { pipelineId: 10 },
    });
    expect(s.wantsFast()).toBe(false);
  });

  it("list and single answers with different time fields do not un-see a seen red", () => {
    const s = store();
    // a list item has no finished_at; the single fetch of the same pipeline has one
    const listed = pl(10, { status: "failed", finishedAt: null, updatedAt: T0 + 6_000 });
    const fetched = pl(10, { status: "failed", finishedAt: T0 + 5_000, updatedAt: T0 + 6_000 });
    feed(s, [listed]);
    s.markSeen("7:b:main", T0 + MIN);
    for (const [i, p] of [fetched, listed, fetched, listed].entries()) {
      feed(s, [p], T0 + (i + 2) * MIN);
      expect(only(s, T0 + (i + 2) * MIN)).toMatchObject({ state: "failed", seen: true });
    }
    expect(only(s, T0 + 9 * MIN).since).toBe(T0 + 6_000);
  });

  it("a scheduled success does not clear a push failure", () => {
    const s = store();
    feed(s, [pl(10, { status: "failed" })]);
    feed(s, [pl(11, { source: "schedule", status: "success", finishedAt: T0 + HOUR })], T0 + HOUR);
    const views = s.views(T0 + HOUR);
    expect(views.find((v) => v.id === "7:b:main")?.state).toBe("failed");
    expect(views.find((v) => v.id === "7:b:main:schedule")?.state).toBe("success");
  });

  it("a canceled newer pipeline does not repair", () => {
    const s = store();
    feed(s, [pl(10, { status: "failed" }), pl(11, { status: "canceled", finishedAt: T0 + MIN })]);
    expect(only(s, T0 + MIN)).toMatchObject({
      state: "failed",
      fixRunning: false,
      target: { pipelineId: 10, failed: true },
    });
    expect(s.redsToRefresh()).toEqual([{ projectId: 7, pipelineId: 10 }]);
  });

  const running = (id: number) => pl(id, { status: "running", finishedAt: null });

  it("a green pipeline that runs again and fails turns the unit red, older failures do not", () => {
    for (const between of [[], [running(10)]]) {
      const s = store();
      feed(s, [pl(10)]);
      feed(s, between);
      feed(s, [pl(9, { status: "failed" }), pl(10, { status: "failed", finishedAt: T0 + MIN })]);
      expect(only(s, T0 + MIN)).toMatchObject({
        state: "failed",
        seen: false,
        target: { pipelineId: 10, failed: true },
      });
    }
    const t = store();
    feed(t, [pl(10)]);
    feed(t, [running(10), pl(9, { status: "failed" })]);
    expect(only(t, T0).state).toBe("running");
  });

  it("a repaired failure right before the green one stays repaired while that one runs again", () => {
    const s = store();
    const old = pl(9, { status: "failed" });
    feed(s, [old, pl(10)]);
    for (let pass = 0; pass < 3; pass++) feed(s, [old, running(10)]);
    expect(only(s, T0).state).toBe("running");
  });

  it("a deleted fix leaves the red it was to repair, also while that one is retried", () => {
    for (const retried of [false, true]) {
      const s = store();
      feed(s, [pl(10, { status: "failed" })]);
      feed(s, retried ? [running(10), running(11)] : [running(11)]);
      s.dropPipeline(7, 11);
      expect(only(s, T0)).toMatchObject({
        state: "failed",
        fixRunning: retried,
        target: { pipelineId: 10 },
      });
      expect(s.wantsFast()).toBe(retried);
      s.dropPipeline(7, 10);
      expect(s.views(T0)).toEqual([]);
    }
  });

  it("a middle pipeline that succeeds while a newer one runs repairs the red", () => {
    const s = store();
    feed(s, [pl(10, { status: "failed" }), running(11), running(12)]);
    expect(only(s, T0)).toMatchObject({ state: "failed", fixRunning: true });

    feed(s, [pl(11, { status: "success", finishedAt: T0 + 5 * MIN })], T0 + 5 * MIN);
    expect(only(s, T0 + 5 * MIN)).toMatchObject({
      state: "running",
      fixRunning: false,
      target: { pipelineId: 12, failed: false },
    });
    expect(s.redsToRefresh()).toEqual([]);

    feed(s, [pl(12, { status: "canceled", finishedAt: T0 + 6 * MIN })], T0 + 6 * MIN);
    expect(only(s, T0 + 6 * MIN)).toMatchObject({ state: "canceled", target: { pipelineId: 12 } });
  });

  it("a middle pipeline that fails while a newer one runs replaces the target and breathes", () => {
    const s = store();
    feed(s, [pl(10, { status: "failed", finishedAt: T0 })]);
    s.markSeen("7:b:main", T0 + MIN);
    feed(s, [running(11), running(12)], T0 + 2 * MIN);
    feed(s, [pl(11, { status: "failed", finishedAt: T0 + 5 * MIN })], T0 + 5 * MIN);
    expect(only(s, T0 + 5 * MIN)).toMatchObject({
      state: "failed",
      seen: false,
      fixRunning: true,
      since: T0 + 5 * MIN,
      target: { pipelineId: 11, failed: true },
    });
  });

  it("a middle pipeline that fails while a newer one runs turns a green unit red", () => {
    const s = store();
    feed(s, [pl(10, { status: "success" }), running(11), running(12)]);
    expect(only(s, T0).state).toBe("running");
    feed(s, [pl(11, { status: "failed", finishedAt: T0 + 5 * MIN })], T0 + 5 * MIN);
    expect(only(s, T0 + 5 * MIN)).toMatchObject({
      state: "failed",
      seen: false,
      fixRunning: true,
      target: { pipelineId: 11 },
    });

    // A failure older than the last green does not.
    const t = store();
    feed(t, [pl(21, { status: "success" }), pl(20, { status: "failed" })]);
    expect(only(t, T0).state).toBe("success");
  });

  it("a manual unit is replaced when a middle pipeline settles while a newer one runs", () => {
    const s = store();
    feed(s, [pl(10, { status: "manual", finishedAt: null }), running(11), running(12)]);
    expect(only(s, T0).state).toBe("manual");
    feed(s, [pl(11, { status: "success", finishedAt: T0 + 5 * MIN })], T0 + 5 * MIN);
    expect(only(s, T0 + 5 * MIN)).toMatchObject({ state: "running", target: { pipelineId: 12 } });
  });

  it("manual is calm and replaced by the next finished pipeline", () => {
    const s = store();
    feed(s, [pl(10, { status: "manual", finishedAt: null, updatedAt: T0 })]);
    expect(only(s, T0)).toMatchObject({
      state: "manual",
      seen: true,
      fixRunning: false,
      since: T0,
      target: { pipelineId: 10, failed: false },
    });

    feed(s, [pl(11, { status: "running", finishedAt: null, updatedAt: T0 + MIN })], T0 + MIN);
    expect(only(s, T0 + MIN)).toMatchObject({ state: "manual", target: { pipelineId: 10 } });
    expect(s.wantsFast()).toBe(true);

    feed(s, [pl(11, { status: "success", finishedAt: T0 + 5 * MIN })], T0 + 5 * MIN);
    expect(only(s, T0 + 5 * MIN)).toMatchObject({
      state: "success",
      since: T0 + 5 * MIN,
      target: { pipelineId: 11 },
    });
  });
});

describe("lifetime and checks", () => {
  it("own green goes after one hour, own red three days after seen or when ended, main stays", () => {
    const s = store();
    feed(s, [
      pl(1, { status: "success", finishedAt: T0 }),
      own(2, "green", { status: "success", finishedAt: T0 }),
      own(3, "red", { status: "failed", finishedAt: T0 }),
      own(4, "refs/merge-requests/5/head", { status: "failed", finishedAt: T0 }),
      own(5, "busy", { status: "running", finishedAt: null }),
    ]);
    const ids = (now: number) =>
      s
        .views(now)
        .map((v) => v.id)
        .sort();

    s.prune(T0 + HOUR - 1, ANSWERED);
    expect(ids(T0 + HOUR - 1)).toEqual(["7:b:busy", "7:b:green", "7:b:main", "7:b:red", "7:mr5"]);
    s.prune(T0 + HOUR, ANSWERED);
    expect(ids(T0 + HOUR)).toEqual(["7:b:busy", "7:b:main", "7:b:red", "7:mr5"]);

    // The same pipeline in the next 24 h window does not bring the unit back.
    feed(s, [own(2, "green", { status: "success", finishedAt: T0 })], T0 + 2 * HOUR);
    expect(ids(T0 + 2 * HOUR)).not.toContain("7:b:green");

    s.endUnit("7:mr5");
    feed(s, [own(4, "refs/merge-requests/5/head", { status: "failed" })], T0 + 2 * HOUR);
    expect(ids(T0 + 2 * HOUR)).toEqual(["7:b:busy", "7:b:main", "7:b:red"]);

    s.prune(T0 + 10 * DAY, ANSWERED);
    expect(ids(T0 + 10 * DAY)).toContain("7:b:red");
    s.markSeen("7:b:red", T0 + 10 * DAY);
    s.prune(T0 + 13 * DAY - 1, ANSWERED);
    expect(ids(T0 + 13 * DAY - 1)).toContain("7:b:red");
    s.prune(T0 + 13 * DAY, ANSWERED);
    expect(ids(T0 + 13 * DAY)).toEqual(["7:b:busy", "7:b:main"]);

    s.prune(T0 + 90 * DAY, ANSWERED);
    expect(ids(T0 + 90 * DAY)).toContain("7:b:main");

    s.keepOnly(new Set());
    expect(s.views(T0 + 90 * DAY)).toEqual([]);
  });

  describe("a pipeline that comes back after its unit ended", () => {
    const at = T0 + HOUR;
    const reload = (s: PipelineStore) => {
      const back = PipelineStore.fromJSON(s.toJSON(), () => {}, ORIGIN);
      back.addProjects([app]);
      return back;
    };
    const timedOut = () => {
      const s = store();
      feed(s, [own(2, "feat", { status: "manual", finishedAt: null })]);
      s.prune(at, ANSWERED);
      expect(s.views(at)).toEqual([]);
      return reload(s);
    };
    const running = own(2, "feat", { status: "running", finishedAt: null });

    it("shows it while it runs and keeps its result", () => {
      const s = timedOut();
      feed(s, [running], at + MIN);
      expect(only(s, at + MIN)).toMatchObject({ id: "7:b:feat", state: "running" });
      // the result counts even where GitLab's clock is behind ours
      feed(s, [own(2, "feat", { status: "failed", finishedAt: at - 1 })], at + 2 * MIN);
      expect(only(s, at + 2 * MIN)).toMatchObject({ state: "failed", seen: false });
    });

    it("shows it when it was updated after the unit ended, not when it is unchanged", () => {
      const s = timedOut();
      const updated = (updatedAt: number) =>
        own(2, "feat", { status: "success", finishedAt: null, updatedAt });
      feed(s, [updated(at)], at + 5 * MIN);
      expect(s.views(at + 5 * MIN)).toEqual([]);
      feed(s, [updated(at + 1)], at + 5 * MIN);
      expect(only(s, at + 5 * MIN).state).toBe("success");
    });

    it("shows the retry of its red pipeline although a newer one was canceled", () => {
      const s = store();
      const canceled = own(3, "feat", { status: "canceled" });
      feed(s, [own(2, "feat", { status: "failed" }), canceled]);
      s.markSeen("7:b:feat", T0);
      const end = T0 + 3 * DAY;
      s.prune(end, ANSWERED);
      const back = reload(s);
      feed(back, [own(2, "feat", { status: "failed" }), canceled], end + MIN);
      expect(back.views(end + MIN)).toEqual([]);
      feed(back, [running, canceled], end + MIN);
      expect(only(back, end + MIN)).toMatchObject({ state: "running", target: { pipelineId: 2 } });
      feed(back, [own(2, "feat", { status: "failed", finishedAt: end - 1 })], end + 2 * MIN);
      expect(only(back, end + 2 * MIN)).toMatchObject({ state: "failed", seen: false });
    });

    it("keeps a unit in mind until its project answers", () => {
      const s = store();
      feed(s, [own(2, "feat")]);
      s.prune(at, new Set());
      expect(s.views(at)).toEqual([]);
      feed(s, [own(2, "feat", { status: "failed", finishedAt: at - MIN })], at + MIN);
      expect(only(s, at + MIN)).toMatchObject({ state: "failed" });
    });

    it("does not bring older pipelines of the unit back with it", () => {
      const s = timedOut();
      feed(s, [own(1, "feat", { status: "failed", updatedAt: at + MIN }), running], at + MIN);
      expect(only(s, at + MIN)).toMatchObject({ state: "running", target: { pipelineId: 2 } });
    });

    it("stays away when the branch was deleted or the MR closed, also after a prune", () => {
      const s = store();
      feed(s, [own(2, "feat", { status: "failed" })]);
      s.endUnit("7:b:feat");
      feed(s, [running], T0 + MIN);
      expect(s.views(T0 + MIN)).toEqual([]);
      s.prune(T0 + MIN, ANSWERED);
      const back = reload(s);
      feed(back, [running], T0 + 2 * MIN);
      expect(back.views(T0 + 2 * MIN)).toEqual([]);
    });
  });

  it("an own nightly on the default branch is main: red until green, never expires or checked", () => {
    const s = store();
    feed(s, [own(30, "main", { source: "schedule", status: "failed", finishedAt: T0 })]);
    expect(only(s, T0)).toMatchObject({
      id: "7:b:main:schedule",
      main: true,
      own: false,
      schedule: true,
      state: "failed",
    });
    s.markSeen("7:b:main:schedule", T0 + MIN);
    expect(s.checksDue(T0 + MIN)).toEqual([]);

    s.prune(T0 + 4 * DAY, ANSWERED);
    expect(only(s, T0 + 4 * DAY)).toMatchObject({ state: "failed", seen: true, main: true });
    expect(s.checksDue(T0 + 4 * DAY)).toEqual([]);

    // A later run by someone else does not change who the unit belongs to.
    feed(s, [pl(31, { source: "schedule", status: "running", finishedAt: null })], T0 + 4 * DAY);
    expect(only(s, T0 + 4 * DAY)).toMatchObject({ main: true, own: false, fixRunning: true });
  });

  it("asks for branch and MR checks of own red units at most every 10 minutes", () => {
    const s = store();
    feed(s, [
      pl(1, { status: "failed" }),
      own(2, "fix", { status: "failed" }),
      own(3, "refs/merge-requests/8/merge", { status: "failed" }),
      own(4, "ok", { status: "success" }),
    ]);
    const due = (now: number) => s.checksDue(now).sort((a, b) => a.unitId.localeCompare(b.unitId));
    expect(due(T0)).toEqual([
      { unitId: "7:b:fix", projectId: 7, branch: "fix", mr: null },
      { unitId: "7:mr8", projectId: 7, branch: null, mr: 8 },
    ]);
    s.noteChecked("7:b:fix", T0);
    expect(due(T0 + 10 * MIN - 1).map((d) => d.unitId)).toEqual(["7:mr8"]);
    expect(due(T0 + 10 * MIN).map((d) => d.unitId)).toEqual(["7:b:fix", "7:mr8"]);
  });

  it("keeps a red tag unit like an own branch unit, without end checks, also after a reload", () => {
    const s = store();
    feed(s, [own(2, "api-1.2.3", { status: "failed" })]);
    s.markTag("7:b:api-1.2.3");
    expect(s.checksDue(T0)).toEqual([]);

    const back = PipelineStore.fromJSON(s.toJSON(), () => {}, ORIGIN);
    back.addProjects([app]);
    expect(back.checksDue(T0 + DAY)).toEqual([]);
    expect(only(back, T0 + DAY)).toMatchObject({ label: "api-1.2.3", state: "failed", own: true });
    // a newer pipeline of the same tag keeps the mark
    feed(back, [own(3, "api-1.2.3", { status: "failed" })], T0 + DAY);
    expect(back.checksDue(T0 + DAY)).toEqual([]);
    // seen, it goes after three days like any own red unit
    back.markSeen("7:b:api-1.2.3", T0 + DAY);
    expect(back.views(T0 + 4 * DAY)).toEqual([]);
  });

  it("loads a unit saved before tags were known as a branch unit", () => {
    const s = store();
    feed(s, [own(2, "fix", { status: "failed" })]);
    const raw = JSON.parse(s.toJSON());
    for (const u of raw.units) delete u.tag;
    const back = PipelineStore.fromJSON(JSON.stringify(raw), () => {}, ORIGIN);
    back.addProjects([app]);
    expect(back.checksDue(T0).map((d) => d.unitId)).toEqual(["7:b:fix"]);
  });

  it("orders failed unseen, failed seen, manual, running, success, canceled; main first", () => {
    const s = store();
    feed(s, [
      own(9, "g", { status: "canceled", finishedAt: T0 }),
      own(8, "f", { status: "success", finishedAt: T0 }),
      own(7, "e", { status: "running", finishedAt: null }),
      own(6, "d", { status: "manual", finishedAt: null }),
      own(5, "c", { status: "failed", finishedAt: T0 }),
      own(4, "a", { status: "failed", finishedAt: T0 + MIN }),
      own(3, "b", { status: "failed", finishedAt: T0 }),
      pl(2, { status: "failed", finishedAt: T0 + 5 * MIN }),
    ]);
    s.markSeen("7:b:c", T0 + 6 * MIN);
    expect(s.views(T0 + 10 * MIN).map((v) => v.label)).toEqual([
      "main",
      "b",
      "a",
      "c",
      "d",
      "e",
      "f",
      "g",
    ]);
  });
});

describe("persistence", () => {
  it("round-trips through toJSON and survives an unreadable or future file with one log line", () => {
    const s = store();
    feed(s, [
      pl(10, { status: "failed", finishedAt: T0 }),
      pl(11, { status: "running", finishedAt: null }),
      own(20, "fix", { status: "failed", finishedAt: T0 }),
      own(21, "green", { status: "success", finishedAt: T0 }),
    ]);
    s.markSeen("7:b:fix", T0 + MIN);
    s.noteChecked("7:b:fix", T0 + MIN);

    const lines: string[] = [];
    const back = PipelineStore.fromJSON(s.toJSON(), (l) => lines.push(l), ORIGIN);
    back.addProjects([app]);
    expect(lines).toEqual([]);
    expect(back.views(T0 + 2 * MIN)).toEqual(s.views(T0 + 2 * MIN));
    expect(back.checksDue(T0 + 2 * MIN)).toEqual([]);
    expect(back.redsToRefresh()).toEqual(s.redsToRefresh());
    expect(back.wantsFast()).toBe(true);

    for (const bad of [null, "{not json", JSON.stringify({ v: 2, units: [] }), "[]"]) {
      const log: string[] = [];
      const empty = PipelineStore.fromJSON(bad, (l) => log.push(l), ORIGIN);
      empty.addProjects([app]);
      expect(empty.views(T0)).toEqual([]);
      expect(log).toHaveLength(1);
      expect(log[0]).not.toMatch(/app|https?:/);
    }
  });

  it("moves an answer from the future to now, so that it ages", () => {
    const s = store();
    s.noteAnswer(7, T0 + DAY);
    s.prune(T0, ANSWERED);
    expect(s.answeredAt(7)).toBe(T0);
  });

  it("shows the remembered units before the projects are named, unless the file has no names", () => {
    const s = store();
    feed(s, [pl(10, { status: "failed" })]);
    const load = (raw: unknown) => {
      const back = PipelineStore.fromJSON(JSON.stringify(raw), () => {}, ORIGIN);
      return back.views(T0).map((v) => [v.id, v.projectName]);
    };
    const raw = JSON.parse(s.toJSON());
    expect(load(raw)).toEqual([["7:b:main", "app"]]);
    expect(load({ ...raw, projects: undefined })).toEqual([]);
    expect(load({ ...raw, projects: [null, { ...app, name: 5 }, { ...app, id: "7" }] })).toEqual(
      [],
    );
  });

  it("a memory written for another address loads empty with one fixed log line", () => {
    const s = store();
    feed(s, [pl(10, { status: "failed", finishedAt: T0 })]);
    const text = s.toJSON();
    expect(JSON.parse(text).origin).toBe(ORIGIN);

    const log: string[] = [];
    const other = PipelineStore.fromJSON(text, (l) => log.push(l), "https://gitlab.h2k.test");
    other.addProjects([app]);
    expect(other.views(T0)).toEqual([]);
    expect(log).toEqual(["gitlab: pipeline memory is for another address, starting empty"]);

    // the plugin drops the units by writing an empty memory for the new address
    const dropped = emptyPipelineMemory("https://gitlab.h2k.test");
    const quiet: string[] = [];
    const fresh = PipelineStore.fromJSON(dropped, (l) => quiet.push(l), "https://gitlab.h2k.test");
    fresh.addProjects([app]);
    expect(fresh.views(T0)).toEqual([]);
    expect(quiet).toEqual([]);
  });
});
