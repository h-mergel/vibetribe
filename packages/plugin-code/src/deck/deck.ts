import {
  animatedIds,
  InboxCycler,
  type Removal,
  type SessionView,
  SlotTable,
  waitingInOrder,
} from "@vibetribe/core";
import {
  BREATH_FPS,
  DEFAULT_MAX_FRAMES,
  KeyBook,
  KeyFrames,
  type PressKind,
} from "@vibetribe/deck";
import type { DeckMirror, HubState } from "@vibetribe/hub";
import type { Platform } from "@vibetribe/infra";
import { DEFAULT_VARIANT, type Variant } from "@vibetribe/render";
import { type KeyFlash, renderSession, type SessionTile } from "@vibetribe/render/sessions";
import { jumpUrlFor } from "../jump/target";
import { isWebJump } from "../opencode-web";
import { FLASH_MS, PressFeedback, STATUS_EXPANDED_MS } from "./feedback";
import { contentSignature, framePriority } from "./frame";
import type { KeyPlacement } from "./keys";
import { Motion } from "./motion";
import type { DeckCommand } from "./press";
import { breathingHomes, homeKeyPress, inboxView, limitKeyPress, tileFor } from "./tiles";

export interface DeckOptions {
  /** Hands one image to one key; true when the surface accepted it. Must not throw (`KeyFrames` sends through it). */
  send: (keyId: string, image: string) => boolean;
  maxFramesPerSecond?: number;
  timeZone?: string;
  /** One line per key whose tile could not be rendered (once until it renders again). */
  log?: (line: string) => void;
  variant?: Variant;
  platform?: Platform;
  /** The link a press opens for a session; null means none. Default: `jumpUrlFor` without a web address. */
  jumpUrl?: (v: SessionView) => string | null;
}

/** Spec §6.3: a slot stays reserved 10 s after /clear or /resume. */
export const RESERVATION_MS = 10_000;

/**
 * Everything between hub state and key images, without the SDK: slot assignment, which tile goes on
 * which key, breathing frames, the image budget, the press seam and the debug mirror. Time is
 * always a parameter. Slots are stable (spec §6.3; KeyBook, SlotTable): new sessions land only
 * on visible keys, and a session that needs attention takes the visible slot of the calmest one.
 */
export class Deck {
  readonly #keys = new KeyBook<KeyPlacement>("slot");
  readonly #slots = new SlotTable(0);
  readonly #cycler = new InboxCycler();
  readonly #frames: KeyFrames<SessionTile>;
  readonly #tileOptions: { timeZone?: string; platform?: Platform };
  readonly #feedback = new PressFeedback();
  readonly #motion: Motion;
  readonly #variant: Variant;
  readonly #jumpUrl: (v: SessionView) => string | null;
  #state: HubState | null = null;

  constructor(o: DeckOptions) {
    this.#tileOptions = { timeZone: o.timeZone, platform: o.platform };
    this.#jumpUrl = o.jumpUrl ?? ((v) => jumpUrlFor(v));
    this.#variant = o.variant ?? DEFAULT_VARIANT;
    const max = o.maxFramesPerSecond ?? DEFAULT_MAX_FRAMES;
    this.#motion = new Motion(max);
    this.#frames = new KeyFrames({
      send: o.send,
      max,
      log: o.log ?? (() => {}),
      render: (tile) => renderSession(tile, { variant: this.#variant }),
      signature: contentSignature,
      priority: framePriority,
      errorText: String,
    });
  }

  get pendingCount(): number {
    return this.#frames.pendingCount;
  }

  /** A key that (re)appears is always redrawn: the app forgets images of hidden keys. */
  keyAppeared(p: KeyPlacement, now: number): void {
    if (!this.#keys.add(p, now)) return;
    this.#frames.forget(p.id);
    // keys of a page reappear one by one: no promotion before update or tick (the first would lose its session)
    this.#sync(now, false);
    // the new key and the inbox (overflow count) are state changes; other keys follow the tick
    this.#render(now);
  }

  keyDisappeared(id: string, now: number): void {
    this.#keys.remove(id, now);
    this.#frames.remove(id);
    this.#feedback.forget(id);
    // a waiting session on the hidden key counts as "+N" at once
    this.#render(now);
  }

  /** New hub state. Removals first (slot release and /clear reservation), then sync, then render. */
  update(state: HubState, removals: Removal[], now: number): void {
    for (const r of removals) {
      const reserve =
        r.reason === "clear" || r.reason === "resume"
          ? { host: r.key.host, cwd: r.cwd, pid: r.pid, until: now + RESERVATION_MS }
          : undefined;
      this.#slots.release(r.id, reserve);
    }
    this.#state = state;
    this.#sync(now, true);
    this.#render(now);
  }

  /** Called every 250 ms: breathing frames, clocks, inbox landing, then the budgeted flush. */
  tick(now: number): DeckCommand[] {
    this.#sync(now, true);
    const out = this.#landing(now);
    this.#render(now);
    this.#frames.flush(now);
    return out;
  }

  press(id: string, kind: PressKind, now: number): DeckCommand[] {
    // InboxCycler contract: settle before every press
    const out = this.#landing(now);
    const key = this.#keys.get(id);
    if (!key || !this.#state) return out;
    const views = this.#state.sessions;
    switch (key.role) {
      case "slot": {
        // the session the key showed in its last accepted image, not the slot table: a promotion
        // can swap the slot between two frames, and a press must act on what the user saw
        const view = this.#view(this.#frames.subjectOf(id));
        if (!view) break;
        if (kind === "long") out.push({ type: "seen", session: view });
        else {
          const cmd = this.#jump(id, view, true, now);
          // a slot press without a link still means the user looked (spec §4.4 a)
          out.push(
            cmd,
            ...(cmd.type === "no_target" ? [{ type: "seen" as const, session: view }] : []),
          );
        }
        break;
      }
      case "inbox": {
        if (kind === "long") {
          for (const v of views)
            if (v.state === "done_unseen") out.push({ type: "seen", session: v });
        } else {
          const target = this.#view(this.#cycler.press(now, waitingInOrder(views)));
          if (target) out.push(this.#jump(id, target, false, now, false));
        }
        break;
      }
      case "limit5h":
      case "limitWeek":
      case "extra": {
        const cmd = limitKeyPress(key.role, this.#state.limits, kind, now);
        if (cmd) out.push(cmd);
        break;
      }
      case "status":
        // tap: all sources for 5 s; hold: diagnostics (the debug page)
        if (kind === "short") this.#feedback.expand(id, now + STATUS_EXPANDED_MS);
        else out.push({ type: "open_debug" });
        break;
      case "home":
        if (kind === "short") out.push(homeKeyPress(key));
        break;
      case "credits":
        if (kind === "short") out.push({ type: "open_credits" });
        break;
    }
    this.#render(now);
    return out;
  }

  /** Spec §9: a jump shows "Open…" on the pressed key; a session without a link shows "No link". */
  #jump(
    keyId: string,
    session: SessionView,
    markSeen: boolean,
    now: number,
    allowWeb = true,
  ): DeckCommand {
    const link = this.#jumpUrl(session);
    // only the slot key opens a web page: the inbox would open one per cycle step
    const url = link !== null && (allowWeb || !isWebJump(link)) ? link : null;
    const kind: KeyFlash = url ? "jumping" : "no_target";
    this.#feedback.flash(keyId, kind, session.id, now + FLASH_MS[kind]);
    return url ? { type: "jump", session, url, markSeen } : { type: "no_target", session };
  }

  /**
   * Spec §6.2: the inbox session the user landed on (5 s without another press). The press that
   * chose it has already jumped there (no second jump); a session without a link was never shown.
   */
  #landing(now: number): DeckCommand[] {
    const view = this.#view(this.#cycler.settle(now));
    const link = view ? this.#jumpUrl(view) : null;
    return view && link !== null && !isWebJump(link) ? [{ type: "landed", session: view }] : [];
  }

  /** Spec §11.1: exactly the images the surface accepted per key, plus the budget figures. */
  mirror(now: number): DeckMirror {
    return {
      at: now,
      sentLastSecond: this.#frames.acceptedLastSecond(now),
      pending: this.#frames.pendingCount,
      keys: this.#keys.all().map((k) => ({
        id: k.id,
        role: k.role,
        slot: k.role === "slot" ? this.#keys.indexOf(k.id) : null,
        device: k.device,
        row: k.row,
        column: k.column,
        image: this.#frames.imageOf(k.id),
        sentAt: this.#frames.atOf(k.id),
      })),
    };
  }

  #view(id: string | null): SessionView | undefined {
    return id === null ? undefined : this.#state?.sessions.find((v) => v.id === id);
  }

  /** Give back sessions of long-hidden keys, grow the table, fill visible slots, then `promote`. */
  #sync(now: number, promote: boolean): void {
    for (const index of this.#keys.releaseHidden(now)) {
      const id = this.#slots.idAt(index);
      if (id !== null) this.#slots.release(id);
    }
    const n = this.#keys.indexCount;
    if (n > this.#slots.count) this.#slots.resize(n);
    if (!this.#state) return;
    const { sessions, pins } = this.#state;
    const visible = (i: number) => this.#keys.isVisibleIndex(i);
    this.#slots.sync(sessions, now, visible);
    if (promote) this.#slots.promote(sessions, now, visible, pins, this.#keys.settled(now));
  }

  /**
   * The one render path of update, tick and key changes: every visible key is drawn, and a tile
   * that cannot be rendered only blanks its own key. A key in its refusal backoff is skipped until
   * it ends, so a change in between still counts as one.
   */
  #render(now: number): void {
    const state = this.#state;
    if (!state) return;
    const views = state.sessions;
    const animated = animatedIds(views, now);
    const slotIds = Array.from({ length: this.#keys.indexCount }, (_, i) => this.#slots.idAt(i));
    const shown = new Set(this.#keys.visibleIndexes().map((i) => slotIds[i]));
    const shownViews = views.filter((v) => shown.has(v.id));
    const inbox = inboxView(state, shown, this.#cycler.current(now));
    // only the comfortable inbox shows a clock (the wait of the session it shows)
    const inboxClock =
      this.#variant === "comfortable" && this.#keys.all().some((k) => k.role === "inbox")
        ? inbox.summary.top
        : null;
    // a breathing home key wants as many frames as a breathing slot key
    const homes = breathingHomes(this.#keys.all(), views, animated);
    const demand = [...shownViews, ...homes];
    const motion = this.#motion.frame(now, { shown: demand, animated, inboxClock });
    const sessionOn = (keyId: string): string | null | undefined => {
      const index = this.#keys.indexOf(keyId);
      return index >= 0 ? this.#slots.idAt(index) : undefined;
    };
    // headroom per second: 4 frames per breathing key plus one for state changes
    const breathing = demand.filter((v) => animated.has(v.id)).length;
    this.#frames.setReserve(BREATH_FPS * breathing + 1);
    const ctx = {
      now,
      animated,
      slotIds,
      inbox,
      ...this.#tileOptions,
      ...this.#feedback.active(now, sessionOn),
      tick: motion.tick,
      clockStepS: motion.clockStepS,
    };
    for (const key of this.#keys.all()) {
      if (!this.#frames.due(key.id, now)) continue;
      const slotIndex = key.role === "slot" ? this.#keys.indexOf(key.id) : -1;
      const breathes =
        key.role === "home"
          ? !key.back && homes.length > 0
          : slotIndex >= 0 && animated.has(slotIds[slotIndex] ?? "");
      this.#frames.draw(key.id, () => tileFor(key, slotIndex, state, ctx), {
        ...(slotIndex >= 0 ? { subject: slotIds[slotIndex] ?? null } : {}),
        breathes,
      });
    }
  }
}
