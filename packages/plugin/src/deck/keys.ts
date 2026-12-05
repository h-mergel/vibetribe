export type KeyRole =
  | "slot"
  | "inbox"
  | "limit5h"
  | "limitWeek"
  | "extra"
  | "status"
  | "home"
  | "pipelines"
  | "pipeline"
  | "credits";

export const KEY_ROLES: readonly KeyRole[] = [
  "slot",
  "inbox",
  "limit5h",
  "limitWeek",
  "extra",
  "status",
  "home",
  "pipelines",
  "pipeline",
  "credits",
];

/** One visible key: the action instance id plus where it sits. */
export interface KeyPlacement {
  id: string;
  role: KeyRole;
  device: string;
  row: number;
  column: number;
  /** home and pipeline live keys: the SDK's device type, which decides whether a profile exists */
  deviceType?: number;
  /** home keys: the instance setting of the key inside the bundled profile that leads back */
  back?: boolean;
}

/** Reading order on the deck: device, then row, then column (plain code-unit order, locale independent). */
export function comparePlacement(a: KeyPlacement, b: KeyPlacement): number {
  if (a.device !== b.device) return a.device < b.device ? -1 : 1;
  return a.row - b.row || a.column - b.column;
}

const isGrid = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n);

/** A slot whose key stays hidden longer than this gives its session back (deleted key, long page switch). */
export const HIDDEN_RELEASE_MS = 60_000;

/** A page switch reports its keys one by one: until this long after the last one, hidden may be momentary. */
export const KEYS_SETTLE_MS = 500;

/**
 * Stable indexes for the keys of one role (spec §6.3: a session keeps its slot). A key gets its
 * index at the first sight of its id; the index never changes afterwards: not when the key moves
 * (re-add with new coordinates), not when it disappears, not when other keys appear before it.
 * Initial indexes therefore follow willAppear order. Only `forget` releases an index; the next new
 * key takes the lowest released one, so the numbering stays as small as the number of keys in use.
 */
class IndexBook {
  readonly #role: KeyRole;
  readonly #keys: ReadonlyMap<string, KeyPlacement>;
  readonly #indexById = new Map<string, number>();
  readonly #idByIndex = new Map<number, string>();
  readonly #released = new Set<number>();
  /** index -> since when its key is hidden */
  readonly #hiddenSince = new Map<number, number>();
  #nextIndex = 0;

  constructor(role: KeyRole, keys: ReadonlyMap<string, KeyPlacement>) {
    this.#role = role;
    this.#keys = keys;
  }

  /** A key of any role became visible: index it if it is one of ours. */
  shown(p: KeyPlacement): void {
    this.#hiddenSince.delete(this.indexOf(p.id));
    if (p.role === this.#role && !this.#indexById.has(p.id)) {
      const index = this.#released.size > 0 ? Math.min(...this.#released) : this.#nextIndex++;
      this.#released.delete(index);
      this.#indexById.set(p.id, index);
      this.#idByIndex.set(index, p.id);
    }
  }

  hidden(id: string, now: number): void {
    const index = this.indexOf(id);
    if (index >= 0 && !this.#hiddenSince.has(index)) this.#hiddenSince.set(index, now);
  }

  releaseHidden(now: number): number[] {
    const released: number[] = [];
    for (const [index, since] of this.#hiddenSince) {
      if (now - since <= HIDDEN_RELEASE_MS) continue;
      this.#hiddenSince.delete(index);
      if (this.forget(index)) released.push(index);
    }
    return released;
  }

  get count(): number {
    return this.#nextIndex;
  }

  indexOf(id: string): number {
    return this.#indexById.get(id) ?? -1;
  }

  isVisible(index: number): boolean {
    const id = this.#idByIndex.get(index);
    return id !== undefined && this.#keys.get(id)?.role === this.#role;
  }

  visibleIndexes(): number[] {
    return [...this.#idByIndex.keys()].filter((i) => this.isVisible(i)).sort((a, b) => a - b);
  }

  forget(index: number): boolean {
    const id = this.#idByIndex.get(index);
    if (id === undefined || this.isVisible(index)) return false;
    this.#idByIndex.delete(index);
    this.#indexById.delete(id);
    this.#released.add(index);
    return true;
  }
}

/**
 * Visible keys by id, plus two stable numberings: one for session slot keys and one for pipeline
 * keys (IndexBook). The two never share an index or affect each other.
 */
export class KeyRegistry {
  readonly #keys = new Map<string, KeyPlacement>();
  readonly #slots = new IndexBook("slot", this.#keys);
  readonly #pipelines = new IndexBook("pipeline", this.#keys);
  #changedAt = Number.NEGATIVE_INFINITY;

  /** False while keys may still be coming and going; a clock set back does not hold it up. */
  settled(now: number): boolean {
    const age = now - this.#changedAt;
    return age < 0 || age >= KEYS_SETTLE_MS;
  }

  /**
   * Register or update a visible key. Returns false and ignores the call when row or column is not
   * a finite integer (an existing key stays as it was); true otherwise.
   */
  add(p: KeyPlacement, now: number): boolean {
    if (!isGrid(p.row) || !isGrid(p.column)) return false;
    this.#changedAt = now;
    this.#keys.set(p.id, { ...p });
    this.#slots.shown(p);
    this.#pipelines.shown(p);
    return true;
  }

  /** The key is no longer visible; its index is kept until `releaseHidden` (`releaseHiddenPipelines`). */
  remove(id: string, now: number): void {
    this.#changedAt = now;
    this.#keys.delete(id);
    this.#slots.hidden(id, now);
    this.#pipelines.hidden(id, now);
  }

  /** Releases (`forgetIndex`) the slot indexes whose key is hidden longer than HIDDEN_RELEASE_MS; returns them. */
  releaseHidden(now: number): number[] {
    return this.#slots.releaseHidden(now);
  }

  /** The same for pipeline indexes. */
  releaseHiddenPipelines(now: number): number[] {
    return this.#pipelines.releaseHidden(now);
  }

  get(id: string): KeyPlacement | undefined {
    return this.#keys.get(id);
  }

  /** Visible keys in placement order. */
  all(): KeyPlacement[] {
    return [...this.#keys.values()].sort(comparePlacement);
  }

  /** Highest slot index ever assigned plus one; never shrinks (released indexes are reused). */
  get slotCount(): number {
    return this.#slots.count;
  }

  /** Stable 0-based slot index of a slot key (visible or not), -1 for unknown, forgotten and non-slot keys. */
  slotIndexOf(id: string): number {
    return this.#slots.indexOf(id);
  }

  /** True while the key owning this slot index is currently visible. */
  isVisibleIndex(index: number): boolean {
    return this.#slots.isVisible(index);
  }

  /** Indexes of currently visible slot keys, ascending (assign new sessions only to these). */
  visibleSlotIndexes(): number[] {
    return this.#slots.visibleIndexes();
  }

  /**
   * Release the index of a hidden slot key (its session has been given back). Returns false for
   * visible or unknown indexes. The next new slot key, the same id included, may take it.
   */
  forgetIndex(index: number): boolean {
    return this.#slots.forget(index);
  }

  /** Highest pipeline index ever assigned plus one. */
  get pipelineCount(): number {
    return this.#pipelines.count;
  }

  /** Stable 0-based index of a pipeline key, -1 for any other key. */
  pipelineIndexOf(id: string): number {
    return this.#pipelines.indexOf(id);
  }

  /** Indexes of currently visible pipeline keys, ascending. */
  visiblePipelineIndexes(): number[] {
    return this.#pipelines.visibleIndexes();
  }
}

/** Top row Inbox, 5h, week, Extra, Status; rows 2–3 are slots 1–10. */
export function defaultMk2Layout(device = "mk2"): KeyPlacement[] {
  const top: KeyRole[] = ["inbox", "limit5h", "limitWeek", "extra", "status"];
  const keys: KeyPlacement[] = top.map((role, column) => ({
    id: `${device}:0:${column}`,
    role,
    device,
    row: 0,
    column,
  }));
  for (let row = 1; row <= 2; row++)
    for (let column = 0; column < 5; column++)
      keys.push({ id: `${device}:${row}:${column}`, role: "slot", device, row, column });
  return keys;
}
