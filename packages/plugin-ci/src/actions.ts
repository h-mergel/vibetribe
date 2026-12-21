import streamDeck, {
  type KeyDownEvent,
  type KeyUpEvent,
  SingletonAction,
  type WillAppearEvent,
  type WillDisappearEvent,
} from "@elgato/streamdeck";
import { PressTracker } from "@vibetribe/deck";
import type { CiController } from "./compose";
import { ACTION_UUIDS, type CiRole } from "./ids";

/**
 * SDK adapter for one key role. `manifestId` is what `registerAction` routes on; the `@action`
 * decorator only sets this same field, so one class serves both roles without subclasses.
 */
export class CiAction extends SingletonAction {
  override readonly manifestId: string;
  readonly #role: CiRole;
  readonly #keys: CiController;
  readonly #presses = new PressTracker();
  readonly #now: () => number;

  constructor(role: CiRole, keys: CiController, now: () => number = Date.now) {
    super();
    this.manifestId = ACTION_UUIDS[role];
    this.#role = role;
    this.#keys = keys;
    this.#now = now;
  }

  override onWillAppear(ev: WillAppearEvent): void {
    // multi-action children and dials have no grid position and never show our images
    if (!ev.action.isKey() || ev.action.isInMultiAction()) return;
    const c = ev.action.coordinates;
    if (!c) return;
    const live = this.#role === "pipelines";
    this.#keys.keyAppeared({
      id: ev.action.id,
      role: this.#role,
      back: live && ev.payload.settings.back === true,
      device: ev.action.device.id,
      // the live key leads into the bundled profile, which exists only for one device type
      ...(live ? { deviceType: ev.action.device.type } : {}),
      row: c.row,
      column: c.column,
    });
  }

  override onWillDisappear(ev: WillDisappearEvent): void {
    // a key that vanishes while held never reports its key-up; the press must not outlive it
    this.#presses.cancel(ev.action.id);
    this.#keys.keyDisappeared(ev.action.id);
  }

  override onKeyDown(ev: KeyDownEvent): void {
    this.#presses.down(ev.action.id, this.#now());
  }

  override onKeyUp(ev: KeyUpEvent): void {
    const kind = this.#presses.up(ev.action.id, this.#now());
    if (kind) this.#keys.press(ev.action.id, kind);
  }
}

/** One action per role; must run before `streamDeck.connect()`. `register` is a seam for tests. */
export function registerActions(
  keys: CiController,
  register: (action: SingletonAction) => void = (a) => streamDeck.actions.registerAction(a),
): void {
  for (const role of Object.keys(ACTION_UUIDS) as CiRole[]) register(new CiAction(role, keys));
}
