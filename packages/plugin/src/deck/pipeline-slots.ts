import { BREATH_FPS, type FrameDemand } from "@vibetribe/core";
import type { HubState, UnitView } from "@vibetribe/hub";
import { PIPELINES_PROFILE } from "../ids";
import type { KeyPlacement, KeyRegistry, KeyRole } from "./keys";
import type { DeckCommand, PressKind } from "./press";
import { pipelinesBlocked, profileKeyPress } from "./tiles";

/** The pipeline live key and the pipeline keys: GitLab's half of the deck. */
export const isPipelineRole = (role: KeyRole): boolean =>
  role === "pipelines" || role === "pipeline";

/**
 * Which unit each pipeline key holds (spec §9): a second, simpler table than the session
 * `SlotTable`. A unit keeps its key while it exists, a hidden key included (a page switch moves
 * nobody). Units without a key fill free visible keys in urgency order; when none is free, such a
 * unit takes the key of the least urgent visible unit if it is more urgent than that one.
 * Urgency is the order of the hub's list. Pure.
 */
export class PipelineSlots {
  #ids: (string | null)[] = [];
  #visible: number[] = [];

  /**
   * `units` in urgency order, `count` the pipeline indexes known, `visible` those on screen.
   * `displace` false (keys still settling) only fills free keys.
   */
  sync(units: UnitView[], count: number, visible: number[], displace = true): void {
    while (this.#ids.length < count) this.#ids.push(null);
    this.#visible = visible.filter((i) => i >= 0 && i < this.#ids.length);
    const rank = new Map(units.map((u, i) => [u.id, i]));
    this.#ids = this.#ids.map((id) => (id !== null && rank.has(id) ? id : null));
    const placed = new Set(this.#ids.filter((id): id is string => id !== null));
    for (const unit of units) {
      if (placed.has(unit.id)) continue;
      const free = this.#visible.find((i) => this.#ids[i] === null);
      let target = free;
      if (target === undefined && displace) {
        const calmest = this.#leastUrgentVisible(rank);
        if (
          calmest !== undefined &&
          (rank.get(this.#ids[calmest] ?? "") ?? -1) > (rank.get(unit.id) ?? 0)
        )
          target = calmest;
      }
      // units come in urgency order: whoever cannot get a key now, neither can the ones after it
      if (target === undefined) break;
      const displaced = this.#ids[target];
      if (displaced) placed.delete(displaced);
      this.#ids[target] = unit.id;
      placed.add(unit.id);
    }
  }

  idAt(i: number): string | null {
    return this.#ids[i] ?? null;
  }

  /** Units not on a visible key (as of the last `sync`). */
  overflow(units: UnitView[]): number {
    const shown = new Set(this.#visible.map((i) => this.#ids[i]));
    return units.filter((u) => !shown.has(u.id)).length;
  }

  /** The key's index was given back (hidden too long): its unit goes back to the queue. */
  release(i: number): void {
    if (i >= 0 && i < this.#ids.length) this.#ids[i] = null;
  }

  #leastUrgentVisible(rank: ReadonlyMap<string, number>): number | undefined {
    let worst: number | undefined;
    for (const i of this.#visible) {
      if (
        worst === undefined ||
        (rank.get(this.#ids[i] ?? "") ?? -1) > (rank.get(this.#ids[worst] ?? "") ?? -1)
      )
        worst = i;
    }
    return worst;
  }
}

/** Deck sync for pipeline keys: give back long-hidden keys, then place the units. */
export function syncPipelines(
  slots: PipelineSlots,
  keys: KeyRegistry,
  state: HubState | null,
  now: number,
  promote: boolean,
): void {
  for (const i of keys.releaseHiddenPipelines(now)) slots.release(i);
  if (!state) return;
  slots.sync(
    state.gitlab?.units ?? [],
    keys.pipelineCount,
    keys.visiblePipelineIndexes(),
    promote && keys.settled(now),
  );
}

/** The unit a pipeline key holds now, or null (another role, no unit, GitLab off). */
export function pipelineUnitOn(
  slots: PipelineSlots,
  keys: KeyRegistry,
  state: HubState,
  keyId: string,
): UnitView | null {
  const id = slots.idAt(keys.pipelineIndexOf(keyId));
  return id === null ? null : (state.gitlab?.units.find((u) => u.id === id) ?? null);
}

/** The unit a pipeline key's tile shows (what a press acts on): none while the keys are blocked. */
export function shownUnit(unit: UnitView | null, state: HubState, now: number): string | null {
  return unit && !pipelinesBlocked(state, now) ? unit.id : null;
}

/**
 * A press on a pipeline key. The live key: short opens the pipelines profile (`no_profile` on a
 * device without it), long does nothing.
 * A pipeline key acts on the unit its last accepted image showed (`shown`): short opens it, long
 * marks it seen; nothing on an empty key, while blocked, or once the unit is gone.
 */
export function pipelineKeyPress(
  key: KeyPlacement,
  kind: PressKind,
  state: HubState,
  shown: string | null,
  now: number,
): DeckCommand | null {
  if (key.role === "pipelines")
    return kind === "short" ? profileKeyPress(key, PIPELINES_PROFILE) : null;
  if (key.role !== "pipeline" || shown === null || pipelinesBlocked(state, now)) return null;
  if (!state.gitlab?.units.some((u) => u.id === shown)) return null;
  return kind === "short"
    ? { type: "open_pipeline", unitId: shown }
    : { type: "pipeline_seen", unitId: shown };
}

/** What the frame budget leaves pipeline keys this render. */
export interface PipelineBudget {
  /** pipeline frames per rolling second (FrameScheduler `setPipelineCap`) */
  cap: number;
  /** too little for every breathing pipeline key: they show fixed images (spec §9) */
  still: boolean;
}

/**
 * Spec §9: Claude's keys come first. Pipeline keys get what is left of `max` after the reserve
 * (Claude's breathing plus one), Claude's clocks and working dots, and headroom for a burst of
 * Claude state changes (one frame per Claude key, at most half the budget); never below 0. They
 * breathe only while that covers BREATH_FPS for each breathing pipeline key, otherwise they fall
 * back to fixed images.
 */
export function pipelineBudget(o: {
  max: number;
  reserve: number;
  claude: FrameDemand;
  keys: readonly KeyPlacement[];
  unitOf: (keyId: string) => UnitView | null;
  state: HubState;
  now: number;
}): PipelineBudget {
  // working dots step every 2 s: half a frame per second each
  const low = o.claude.secondClocks + Math.ceil(o.claude.working / 2);
  const claudeKeys = o.keys.filter((k) => !isPipelineRole(k.role)).length;
  const headroom = Math.min(claudeKeys, Math.ceil(o.max / 2));
  const cap = Math.max(0, o.max - o.reserve - low - headroom);
  const breathing = breathingPipelineKeys(o.keys, o.unitOf, o.state, o.now);
  return { cap, still: cap < BREATH_FPS * breathing };
}

const breathes = (u: UnitView | null | undefined): boolean => u?.state === "failed" && !u.seen;

/** Visible pipeline keys that would breathe: an unseen failure on the key, or on top of the live key. */
export function breathingPipelineKeys(
  keys: readonly KeyPlacement[],
  unitOf: (keyId: string) => UnitView | null,
  state: HubState,
  now: number,
): number {
  if (pipelinesBlocked(state, now)) return 0;
  const top = state.gitlab?.units[0];
  return keys.filter((k) =>
    k.role === "pipelines" ? breathes(top) : k.role === "pipeline" && breathes(unitOf(k.id)),
  ).length;
}
