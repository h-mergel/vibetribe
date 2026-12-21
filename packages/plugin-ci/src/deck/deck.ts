import {
  BREATH_FPS,
  DEFAULT_MAX_FRAMES,
  FRAME_PRIORITY,
  KeyBook,
  KeyFrames,
  type PressKind,
} from "@vibetribe/deck";
import { errorName } from "@vibetribe/infra";
import { PipelineSlots, type PipelinesState, type UnitView } from "@vibetribe/pipelines";
import { DEFAULT_VARIANT, type Variant } from "@vibetribe/render";
import { type PipelineFamilyTile, renderPipeline } from "@vibetribe/render/pipelines";
import { breathingKeys } from "./budget";
import type { CiKeyPlacement } from "./keys";
import { type CiCommand, ciKeyPress } from "./press";
import { type CiState, contentSignature, liveTile, pipelinesBlocked, pipelineTile } from "./tiles";

export interface CiDeckOptions {
  /** Hands one image to one key; true when the surface accepted it. Must not throw (`KeyFrames` sends through it). */
  send: (keyId: string, image: string) => boolean;
  state: (now: number) => PipelinesState;
  /** Whether a token is stored for the configured origin; false until the settings are read. */
  hasToken: () => boolean;
  maxFramesPerSecond?: number;
  timeZone?: string;
  variant?: Variant;
  /** One line per key whose tile could not be rendered (once until it renders again). */
  log?: (line: string) => void;
}

export class CiDeck {
  readonly #keys = new KeyBook<CiKeyPlacement>("pipeline");
  readonly #slots = new PipelineSlots();
  readonly #frames: KeyFrames<PipelineFamilyTile>;
  readonly #state: (now: number) => PipelinesState;
  readonly #hasToken: () => boolean;
  readonly #timeZone: string | undefined;

  constructor(o: CiDeckOptions) {
    this.#state = o.state;
    this.#hasToken = o.hasToken;
    this.#timeZone = o.timeZone;
    const variant = o.variant ?? DEFAULT_VARIANT;
    this.#frames = new KeyFrames({
      send: o.send,
      max: o.maxFramesPerSecond ?? DEFAULT_MAX_FRAMES,
      log: o.log ?? (() => {}),
      render: (tile) => renderPipeline(tile, { variant }),
      signature: contentSignature,
      priority: (_tile, changed, breathes) =>
        changed ? FRAME_PRIORITY.state : breathes ? FRAME_PRIORITY.breathe : FRAME_PRIORITY.clock,
      errorText: errorName,
    });
  }

  /** A key that (re)appears is always redrawn: the app forgets images of hidden keys. */
  keyAppeared(p: CiKeyPlacement, now: number): void {
    if (!this.#keys.add(p, now)) return;
    this.#frames.forget(p.id);
    // keys of a page reappear one by one: no displacement before they settle
    this.#draw(now, false);
  }

  keyDisappeared(id: string, now: number): void {
    this.#keys.remove(id, now);
    this.#frames.remove(id);
  }

  /** Draws every visible key and sends what the budget allows; call it on every change and tick. */
  render(now: number): void {
    this.#draw(now, true);
  }

  press(id: string, kind: PressKind, now: number): CiCommand[] {
    const key = this.#keys.get(id);
    if (!key) return [];
    const cmd = ciKeyPress(key, kind, this.#current(now), this.#frames.subjectOf(id));
    return cmd ? [cmd] : [];
  }

  #current(now: number): CiState {
    return { ...this.#state(now), now, hasToken: this.#hasToken() };
  }

  #unitOn(key: CiKeyPlacement, units: readonly UnitView[]): UnitView | null {
    if (key.role === "pipelines") return key.back ? null : (units[0] ?? null);
    const id = this.#slots.idAt(this.#keys.indexOf(key.id));
    return id === null ? null : (units.find((u) => u.id === id) ?? null);
  }

  #draw(now: number, displace: boolean): void {
    const s = this.#current(now);
    const units = s.view?.units ?? [];
    for (const i of this.#keys.releaseHidden(now)) this.#slots.release(i);
    this.#slots.sync(
      units,
      this.#keys.indexCount,
      this.#keys.visibleIndexes(),
      displace && this.#keys.settled(now),
    );
    const blocked = pipelinesBlocked(s);
    const keys = this.#keys.all().map((key) => ({ key, unit: this.#unitOn(key, units) }));
    const breathing = blocked
      ? new Set<string>()
      : breathingKeys(
          keys.map(({ key, unit }) => ({ keyId: key.id, unit })),
          units,
        );
    // breath frames bypass the reserve, so it must cover them for one frame per second to stay free
    this.#frames.setReserve(BREATH_FPS * breathing.size + 1);
    for (const { key, unit } of keys) {
      if (!this.#frames.due(key.id, now)) continue;
      const pressable = key.role === "pipeline" && unit !== null && !blocked;
      const ctx = { breathes: breathing.has(key.id), timeZone: this.#timeZone };
      this.#frames.draw(
        key.id,
        () => (key.role === "pipelines" ? liveTile(key.back, s, ctx) : pipelineTile(unit, s, ctx)),
        { subject: pressable ? unit.id : null, breathes: ctx.breathes },
      );
    }
    this.#frames.flush(now);
  }
}
