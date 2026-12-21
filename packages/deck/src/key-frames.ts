import { svgDataUrl } from "./image";
import { type FramePriority, FrameScheduler } from "./scheduler";
import { ShownFrames } from "./shown";

/** Elgato guideline: 10 setImage per second for the whole plugin. */
export const DEFAULT_MAX_FRAMES = 10;

export interface KeyFramesOptions<Tile> {
  /** Hands one image to one key; true when the surface accepted it. Must not throw (FrameScheduler). */
  send: (keyId: string, image: string) => boolean;
  max: number;
  log: (line: string) => void;
  /** Returns the SVG of a tile; may throw. */
  render: (tile: Tile) => string;
  /** Two tiles with equal signatures count as unchanged (a state change otherwise). */
  signature: (tile: Tile) => string;
  priority: (tile: Tile, changed: boolean, breathes: boolean) => FramePriority;
  errorText: (err: unknown) => string;
}

/**
 * From tile to key: rendering, the state-frame signature, the frame budget, refusal backoff and
 * what each key shows. A tile that cannot be built or rendered only blanks its own key and logs
 * once until it renders again.
 */
export class KeyFrames<Tile> {
  readonly #scheduler: FrameScheduler;
  /** what each key shows: last accepted image and subject, refusal backoff */
  readonly #shown = new ShownFrames();
  readonly #signature = new Map<string, string>();
  readonly #failing = new Set<string>();
  readonly #o: KeyFramesOptions<Tile>;
  #flushAt = 0;

  constructor(o: KeyFramesOptions<Tile>) {
    this.#o = o;
    this.#scheduler = new FrameScheduler((id, image) => {
      // only accepted images count for the mirror and the budget figures
      if (o.send(id, image)) this.#shown.accepted(id, image, this.#flushAt);
      else this.#shown.refused(id, this.#flushAt);
    }, o.max);
  }

  get pendingCount(): number {
    return this.#scheduler.pendingCount;
  }

  /** Frames per second kept free for state changes and breath steps. */
  setReserve(frames: number): void {
    this.#scheduler.setReserve(frames);
  }

  /** False while the key is in its refusal backoff: skip drawing it, so a change still counts as one. */
  due(id: string, now: number): boolean {
    return this.#shown.due(id, now);
  }

  /**
   * Draws one key. `subject` is what a press on it acts on; undefined for a key without one.
   * `breathes`: this frame is a breath step when the content is unchanged.
   */
  draw(id: string, tile: () => Tile, o: { subject?: string | null; breathes: boolean }): void {
    try {
      const t = tile();
      const image = svgDataUrl(this.#o.render(t));
      const signature = this.#o.signature(t);
      const changed = this.#signature.get(id) !== signature;
      this.#signature.set(id, signature);
      this.#failing.delete(id);
      if (o.subject !== undefined) this.#shown.queue(id, o.subject, image);
      this.#scheduler.submit(id, image, this.#o.priority(t, changed, o.breathes));
    } catch (err) {
      if (!this.#failing.has(id)) {
        this.#failing.add(id);
        this.#o.log(`tile for ${id} failed: ${this.#o.errorText(err)}`);
      }
    }
  }

  /** The next image of this key is sent as a state change: the app forgets images of hidden keys. */
  forget(id: string): void {
    this.#scheduler.forget(id);
    this.#shown.forget(id);
    this.#signature.delete(id);
  }

  /** The key is gone: also forgets that its tile failed. */
  remove(id: string): void {
    this.forget(id);
    this.#failing.delete(id);
  }

  flush(now: number): void {
    this.#flushAt = now;
    this.#scheduler.flush(now);
    // a refused frame is not on the key: the next render sends it again, as a changed one
    for (const id of this.#shown.afterFlush()) {
      this.#scheduler.forget(id);
      this.#signature.delete(id);
    }
  }

  /** The subject the key showed in its last accepted image. */
  subjectOf(id: string): string | null {
    return this.#shown.subjectOf(id);
  }

  imageOf(id: string): string | null {
    return this.#shown.imageOf(id);
  }

  atOf(id: string): number | null {
    return this.#shown.atOf(id);
  }

  acceptedLastSecond(now: number): number {
    return this.#shown.acceptedLastSecond(now);
  }
}
