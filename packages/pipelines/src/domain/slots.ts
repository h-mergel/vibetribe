/** What the slot table reads of a pipeline unit. */
export interface SlotUnit {
  id: string;
}

/**
 * Which unit each pipeline key holds (spec §9): a second, simpler table than the session
 * `SlotTable`. A unit keeps its key while it exists, a hidden key included (a page switch moves
 * nobody). Units without a key fill free visible keys in urgency order; when none is free, such a
 * unit takes the key of the least urgent visible unit if it is more urgent than that one. Pure.
 */
export class PipelineSlots {
  #ids: (string | null)[] = [];
  #visible: number[] = [];

  /**
   * `units` in urgency order, `count` the pipeline indexes known, `visible` those on screen.
   * `displace` false (keys still settling) only fills free keys.
   */
  sync(units: readonly SlotUnit[], count: number, visible: number[], displace = true): void {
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
  overflow(units: readonly SlotUnit[]): number {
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
