import { IndexBook } from "./index-book";

/** A page switch reports its keys one by one: until this long after the last one, hidden may be momentary. */
export const KEYS_SETTLE_MS = 500;

export interface KeyBookPlacement {
  id: string;
  role: string;
  device: string;
  row: number;
  column: number;
}

const isGrid = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n);

/** Reading order on the deck: device, then row, then column (plain code-unit order, locale independent). */
export function comparePlacement(a: KeyBookPlacement, b: KeyBookPlacement): number {
  if (a.device !== b.device) return a.device < b.device ? -1 : 1;
  return a.row - b.row || a.column - b.column;
}

/** Visible keys by id, plus a stable numbering of the keys of one role (IndexBook). */
export class KeyBook<P extends KeyBookPlacement> {
  readonly #keys = new Map<string, P>();
  readonly #indexes: IndexBook<string>;
  #changedAt = Number.NEGATIVE_INFINITY;

  constructor(indexedRole: string) {
    this.#indexes = new IndexBook(indexedRole, this.#keys);
  }

  /** False while keys may still be coming and going; a clock set back does not hold it up. */
  settled(now: number): boolean {
    const age = now - this.#changedAt;
    return age < 0 || age >= KEYS_SETTLE_MS;
  }

  /**
   * Register or update a visible key. Returns false and ignores the call when row or column is not
   * a finite integer (an existing key stays as it was); true otherwise.
   */
  add(p: P, now: number): boolean {
    if (!isGrid(p.row) || !isGrid(p.column)) return false;
    this.#changedAt = now;
    this.#keys.set(p.id, { ...p });
    this.#indexes.shown(p);
    return true;
  }

  /** The key is no longer visible; its index is kept until `releaseHidden`. */
  remove(id: string, now: number): void {
    this.#changedAt = now;
    this.#keys.delete(id);
    this.#indexes.hidden(id, now);
  }

  /** Releases the indexes whose key is hidden longer than HIDDEN_RELEASE_MS and returns them; the next new key of the role may take one. */
  releaseHidden(now: number): number[] {
    return this.#indexes.releaseHidden(now);
  }

  get(id: string): P | undefined {
    return this.#keys.get(id);
  }

  /** Visible keys in placement order. */
  all(): P[] {
    return [...this.#keys.values()].sort(comparePlacement);
  }

  /** Highest index ever assigned plus one; never shrinks (released indexes are reused). */
  get indexCount(): number {
    return this.#indexes.count;
  }

  /** Stable 0-based index of a key of the indexed role (visible or not), -1 for unknown, forgotten and other keys. */
  indexOf(id: string): number {
    return this.#indexes.indexOf(id);
  }

  /** True while the key owning this index is currently visible. */
  isVisibleIndex(index: number): boolean {
    return this.#indexes.isVisible(index);
  }

  /** Indexes of the currently visible keys of the indexed role, ascending. */
  visibleIndexes(): number[] {
    return this.#indexes.visibleIndexes();
  }
}
