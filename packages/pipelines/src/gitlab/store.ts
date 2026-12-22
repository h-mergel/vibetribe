import { type Ended, parseMemory, serializeMemory } from "./memory";
import type { PipelineInfo, ProjectInfo } from "./types";
import {
  applyPipeline,
  createUnit,
  forgetPipeline,
  seenKeyOf,
  shownOf,
  tier,
  type Unit,
  type UnitView,
  unitKeyOf,
} from "./unit";

/** An own green, manual or canceled unit goes this long after its pipeline ended. */
export const OWN_DONE_KEEP_MS = 3_600_000;
/** An own red unit goes this long after it was seen. */
export const OWN_RED_KEEP_MS = 3 * 24 * 3_600_000;
/** Branch and MR checks of an own red unit, at most this often. */
export const CHECK_EVERY_MS = 10 * 60_000;
/**
 * An ended unit is not re-created from its old pipelines for this long: the own-pipeline window
 * (`updated_after = now − 24 h`) has let them go by then.
 */
const ENDED_KEEP_MS = 24 * 3_600_000;

/** GitLab keeps the ID when a manual job is started or a job is retried after the unit ended by time. */
const runsAgain = (e: Ended, p: PipelineInfo): boolean =>
  !e.gone &&
  (p.id === e.pipelineId || p.id === e.redId) &&
  (p.status === "running" || (e.at !== null && p.updatedAt > e.at));

const tracks = (u: Unit, pipelineId: number): boolean =>
  u.latest.id === pipelineId || u.red?.id === pipelineId;

/**
 * Pipeline units with red-until-green, "fix running" and "seen" (spec §5). Pure: no I/O, no
 * timers; time always comes in as a parameter.
 */
export class PipelineStore {
  /** The GitLab address the units belong to; a memory of another address is not loaded. */
  readonly #origin: string;
  /** Named by GitLab, now or before a restart; units of others are kept but not shown. */
  readonly #projects = new Map<number, ProjectInfo>();
  readonly #units = new Map<string, Unit>();
  readonly #ended = new Map<string, Ended>();
  readonly #answered = new Map<number, number>();

  constructor(origin: string) {
    this.#origin = origin;
  }

  addProjects(list: ProjectInfo[]): void {
    for (const p of list) this.#projects.set(p.id, p);
  }

  /** Forgets everything about projects that are no longer in the settings. */
  keepOnly(configured: ReadonlySet<number>): void {
    for (const map of [this.#projects, this.#answered]) {
      for (const id of map.keys()) if (!configured.has(id)) map.delete(id);
    }
    for (const u of this.#units.values()) {
      if (!configured.has(u.projectId)) this.#units.delete(u.id);
    }
  }

  ingest(projectId: number, list: PipelineInfo[], o: { me: string; now: number }): void {
    const project = this.#projects.get(projectId);
    if (!project) return;
    const sorted = list.filter((p) => p.projectId === projectId).sort((a, b) => a.id - b.id);
    for (const p of sorted) {
      const key = unitKeyOf(p, project.defaultBranch);
      if (!key) continue;
      // The default branch, its schedule unit included, is main whoever started the pipeline.
      const main = key.branch === project.defaultBranch;
      const own = !main && p.username === o.me;
      if (!main && !own) continue;
      const ended = this.#ended.get(key.id);
      const unit = this.#units.get(key.id);
      const past = ended !== undefined && p.id <= ended.pipelineId;
      if (past && !(unit && tracks(unit, p.id)) && !runsAgain(ended, p)) continue;
      if (unit) applyPipeline(unit, p);
      else this.#units.set(key.id, createUnit(key, p, main, own));
    }
  }

  noteAnswer(projectId: number, now: number): void {
    this.#answered.set(projectId, now);
  }

  /** When the project last answered without an error, remembered across restarts. */
  answeredAt(projectId: number): number | null {
    return this.#answered.get(projectId) ?? null;
  }

  markSeen(unitId: string, now: number): void {
    const u = this.#units.get(unitId);
    if (!u?.red) return;
    u.seenKey = seenKeyOf(u.red);
    u.seenAt = now;
  }

  /** Branch (and no tag of that name) deleted, MR merged or closed: an own unit goes. Main units never end this way. */
  endUnit(unitId: string): void {
    const u = this.#units.get(unitId);
    if (u?.own) this.#end(u, null);
  }

  /** A pipeline deleted in GitLab: its unit falls back to what else it knows, or goes until the next one. */
  dropPipeline(projectId: number, pipelineId: number): void {
    for (const u of [...this.#units.values()]) {
      if (u.projectId === projectId && !forgetPipeline(u, pipelineId)) this.#units.delete(u.id);
    }
  }

  /** The branch check missed but a tag of that name exists: stop checking, keep the unit. */
  markTag(unitId: string): void {
    const u = this.#units.get(unitId);
    if (u) u.tag = true;
  }

  /** `now` is null when the branch or MR is gone; the next prune dates it. */
  #end(u: Unit, now: number | null): void {
    this.#units.delete(u.id);
    this.#ended.set(u.id, {
      pipelineId: u.latest.id,
      redId: u.red?.id ?? null,
      at: now,
      gone: now === null,
    });
  }

  /** Own units past their time (spec §5). Units that are not own stay while configured. */
  #expired(u: Unit, now: number): boolean {
    if (!u.own) return false;
    if (u.red) {
      const seen = u.seenAt !== null && u.seenKey === seenKeyOf(u.red);
      return seen && now - (u.seenAt as number) >= OWN_RED_KEEP_MS;
    }
    if (u.latest.status === "running") return false;
    return now - shownOf(u).doneAt >= OWN_DONE_KEEP_MS;
  }

  /**
   * `answered`: the projects whose own list came in this pass. Without it a unit past its time is
   * only hidden: a run that ended while GitLab was away would count as older than the end.
   */
  prune(now: number, answered: ReadonlySet<number>): void {
    for (const [id, e] of this.#ended) {
      if (e.at === null) e.at = now;
      else if (now - e.at >= ENDED_KEEP_MS) this.#ended.delete(id);
    }
    // the clock was set back: a time in the future would look fresh until it is reached
    for (const [id, at] of this.#answered) if (at > now) this.#answered.set(id, now);
    for (const u of [...this.#units.values()]) {
      if (answered.has(u.projectId) && this.#expired(u, now)) this.#end(u, now);
    }
  }

  /** Units of named projects that are not past their time. */
  #visible(now: number | null): { u: Unit; project: ProjectInfo }[] {
    const out: { u: Unit; project: ProjectInfo }[] = [];
    for (const u of this.#units.values()) {
      const project = this.#projects.get(u.projectId);
      if (project && (now === null || !this.#expired(u, now))) out.push({ u, project });
    }
    return out;
  }

  /** In urgency order: tier, then main before own, then the older `since` first. */
  views(now: number): UnitView[] {
    return this.#visible(now)
      .map(({ u, project }) => this.#view(u, project))
      .sort(
        (a, b) =>
          tier(a) - tier(b) ||
          Number(b.main) - Number(a.main) ||
          a.since - b.since ||
          a.id.localeCompare(b.id),
      );
  }

  #view(u: Unit, project: ProjectInfo): UnitView {
    const red = u.red;
    const base = {
      id: u.id,
      projectId: u.projectId,
      projectName: project.name,
      label: u.label,
      main: u.main,
      own: u.own,
      schedule: u.schedule,
    };
    if (red) {
      return {
        ...base,
        state: "failed",
        fixRunning: red.retrying || (u.latest.id > red.id && u.latest.status === "running"),
        seen: u.seenKey === seenKeyOf(red),
        since: red.failedAt,
        target: { projectId: u.projectId, pipelineId: red.id, webUrl: red.webUrl, failed: true },
      };
    }
    const shown = shownOf(u);
    return {
      ...base,
      state: shown.status,
      fixRunning: false,
      seen: true,
      since: shown.since,
      target: { projectId: u.projectId, pipelineId: shown.id, webUrl: shown.webUrl, failed: false },
    };
  }

  /** Own red units with a branch or MR whose end check is due (at most every 10 min each). */
  checksDue(
    now: number,
  ): { unitId: string; projectId: number; branch: string | null; mr: number | null }[] {
    return this.#visible(now)
      .map(({ u }) => u)
      .filter(
        (u) =>
          u.own &&
          u.red !== null &&
          !u.tag &&
          (u.branch !== null || u.mr !== null) &&
          (u.checkedAt === null || now - u.checkedAt >= CHECK_EVERY_MS),
      )
      .map((u) => ({ unitId: u.id, projectId: u.projectId, branch: u.branch, mr: u.mr }));
  }

  noteChecked(unitId: string, now: number): void {
    const u = this.#units.get(unitId);
    if (u) u.checkedAt = now;
  }

  /** Something runs: a newer pipeline, or a retry of a red one. Projects in `except` do not count. */
  wantsFast(except: ReadonlySet<number> = new Set()): boolean {
    return this.#visible(null).some(
      ({ u }) => !except.has(u.projectId) && (u.latest.status === "running" || !!u.red?.retrying),
    );
  }

  /** Remembered red pipelines, to fetch directly (they may be outside every list). */
  redsToRefresh(): { projectId: number; pipelineId: number }[] {
    return this.#visible(null).flatMap(({ u }) =>
      u.red ? [{ projectId: u.projectId, pipelineId: u.red.id }] : [],
    );
  }

  /**
   * Running pipelines the units show as their newest, to fetch directly when this pass's lists
   * left them out (a busy branch pushes them out of the latest five).
   */
  runningToRefresh(): { projectId: number; pipelineId: number }[] {
    return this.#visible(null).flatMap(({ u }) =>
      u.latest.status === "running" ? [{ projectId: u.projectId, pipelineId: u.latest.id }] : [],
    );
  }

  toJSON(): string {
    return serializeMemory(this.#origin, {
      units: [...this.#units.values()],
      ended: [...this.#ended].map(([id, e]) => ({ id, ...e })),
      answered: [...this.#answered].map(([id, at]) => ({ id, at })),
      projects: [...this.#projects.values()],
    });
  }

  /**
   * Untrusted file content; null, unreadable, another version or another GitLab address gives an
   * empty store and one log line.
   */
  static fromJSON(text: string | null, log: (l: string) => void, origin: string): PipelineStore {
    const store = new PipelineStore(origin);
    const memory = parseMemory(text, log, origin);
    if (!memory) return store;
    for (const u of memory.units) store.#units.set(u.id, u);
    for (const { id, ...e } of memory.ended) store.#ended.set(id, e);
    for (const { id, at } of memory.answered) store.#answered.set(id, at);
    store.addProjects(memory.projects);
    return store;
  }
}

/** The memory of a store without units, for dropping the units of an old address. */
export function emptyPipelineMemory(origin: string): string {
  return new PipelineStore(origin).toJSON();
}
