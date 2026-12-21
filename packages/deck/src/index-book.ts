/** A slot whose key stays hidden longer than this gives its session back (deleted key, long page switch). */
export const HIDDEN_RELEASE_MS = 60_000;

/**
 * Stable indexes for the keys of one role (a session keeps its slot). A key gets its
 * index at the first sight of its id; the index never changes afterwards: not when the key moves
 * (re-add with new coordinates), not when it disappears, not when other keys appear before it.
 * Initial indexes therefore follow willAppear order. Only `forget` releases an index; the next new
 * key takes the lowest released one, so the numbering stays as small as the number of keys in use.
 */
export class IndexBook<R extends string> {
  readonly #role: R;
  readonly #keys: ReadonlyMap<string, { role: string }>;
  readonly #indexById = new Map<string, number>();
  readonly #idByIndex = new Map<number, string>();
  readonly #released = new Set<number>();
  /** index -> since when its key is hidden */
  readonly #hiddenSince = new Map<number, number>();
  #nextIndex = 0;

  constructor(role: R, keys: ReadonlyMap<string, { role: string }>) {
    this.#role = role;
    this.#keys = keys;
  }

  /** A key of any role became visible: index it if it is one of ours. */
  shown(p: { id: string; role: string }): void {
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
