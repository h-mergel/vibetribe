import {
  type InboxSummary,
  loginLeft,
  needsAttention,
  type SessionView,
  waitingInOrder,
} from "@vibetribe/core";
import { breathLevel, breathStepStart, type PressKind, profileFor } from "@vibetribe/deck";
import type { HubState } from "@vibetribe/hub";
import type { Platform } from "@vibetribe/infra";
import {
  extraTile,
  homeTile,
  inboxTile,
  type KeyFlash,
  limitTile,
  type SessionTile,
  slotTile,
} from "@vibetribe/render/sessions";
import { BUNDLED_PROFILE } from "../ids";
import { PROFILES } from "../layouts";
import type { KeyPlacement } from "./keys";
import type { DeckCommand } from "./press";
import { homeHealth, statusTile } from "./status";

/** What the inbox key shows (`inboxView`). */
export interface InboxView {
  summary: InboxSummary;
  /** 1-based position among the waiting sessions while cycling */
  cycle: { index: number; total: number } | null;
}

/** The breath of an episode that started at `since`, as render's `ClockContext.breath` wants it. */
const breathAt =
  (now: number) =>
  (since: number): { level: number; clockAt: number } => ({
    level: breathLevel(now, since),
    clockAt: breathStepStart(now, since),
  });

export interface TileContext {
  now: number;
  /** session ids that breathe this frame (core `animatedIds`) */
  animated: Set<string>;
  /** session id per visible slot index, null = empty slot */
  slotIds: (string | null)[];
  inbox: InboxView;
  timeZone?: string;
  /** press feedback by key id (Deck flashes); absent = none */
  flash?: ReadonlyMap<string, KeyFlash>;
  /** lit working dot, 0–2 (Deck motion); default 0 */
  tick?: number;
  /** step of clocks under one minute (budget guard); default 1 */
  clockStepS?: 1 | 2;
  /** status keys that show all sources (5 s after a tap) */
  expanded?: ReadonlySet<string>;
  /** whose rows the status and home keys read (spec §6.10); default windows */
  platform?: Platform;
}

/**
 * What the inbox shows: normally the most urgent waiting session; while cycling (5 s after a
 * press) the session that press jumped to (`cycleId`, core `InboxCycler.current`), with its
 * position among the sessions waiting now. A session that stopped waiting ends the cycle display.
 * "+N" (spec §6.3) counts the sessions that need attention and are not on a visible key
 * (`onKeys`); calm sessions without a key are no reason to look at the inbox.
 */
export function inboxView(
  state: HubState,
  onKeys: ReadonlySet<string | null>,
  cycleId: string | null = null,
): InboxView {
  const waiting = waitingInOrder(state.sessions);
  const i = cycleId === null ? -1 : waiting.findIndex((v) => v.id === cycleId);
  const cycled = waiting[i];
  const summary = {
    top: cycled ?? waiting[0] ?? null,
    waitingCount: waiting.length,
    overflowCount: state.sessions.filter((v) => needsAttention(v) && !onKeys.has(v.id)).length,
  };
  return { summary, cycle: cycled ? { index: i + 1, total: waiting.length } : null };
}

/**
 * What a press on a limit key asks for: signing in while the key shows "Sign in" or the login
 * warning, short or long (holding the key is what people try); otherwise, short only, a refresh
 * (5h, Week) or the page where the user switches Extra Usage on or off. Null: nothing.
 */
export function limitKeyPress(
  role: "limit5h" | "limitWeek" | "extra",
  { extra, auth, loginExpiresAt }: HubState["limits"],
  kind: PressKind,
  now: number,
): DeckCommand | null {
  if (role === "extra") {
    if (extraTile(extra, auth).note === "Sign in") return { type: "open_sign_in" };
    return kind === "short" ? { type: "open_usage" } : null;
  }
  if (auth === "expired" || loginLeft(loginExpiresAt, now) !== null)
    return { type: "open_sign_in" };
  return kind === "short" ? { type: "refresh_usage" } : null;
}

/**
 * The session whose breath each visible home key shows: one entry per key, none while the most
 * urgent session does not breathe. The key inside the bundled profile only shows its arrow.
 */
export function breathingHomes(
  keys: readonly KeyPlacement[],
  views: SessionView[],
  animated: ReadonlySet<string>,
): SessionView[] {
  const top = waitingInOrder(views)[0];
  if (!top || !animated.has(top.id)) return [];
  return keys.filter((k) => k.role === "home" && !k.back).map(() => top);
}

/**
 * A short press on a home key: back to the previous profile, into the bundled profile, or none
 * exists for this device (`profileFor`).
 */
export function homeKeyPress(key: KeyPlacement): DeckCommand {
  const target = { keyId: key.id, device: key.device };
  if (key.back) return { type: "switch_profile", ...target };
  return profileFor(PROFILES, BUNDLED_PROFILE, key.deviceType)
    ? { type: "switch_profile", ...target, profile: BUNDLED_PROFILE }
    : { type: "no_profile", ...target };
}

/**
 * The tile one key shows for the given hub state. `slotIndex` is the key's position among the
 * slot keys (ignored for other roles). Pure; the deck decides when to render.
 */
export function tileFor(
  key: KeyPlacement,
  slotIndex: number,
  state: HubState,
  ctx: TileContext,
): SessionTile {
  const { limits } = state;
  switch (key.role) {
    case "slot": {
      const id = ctx.slotIds[slotIndex] ?? null;
      const view = id === null ? undefined : state.sessions.find((v) => v.id === id);
      if (!view) return { kind: "empty" };
      return slotTile(view, {
        now: ctx.now,
        animated: ctx.animated.has(view.id),
        breath: breathAt(ctx.now),
        flash: ctx.flash?.get(key.id) ?? null,
        tick: ctx.tick ?? 0,
        clockStepS: ctx.clockStepS ?? 1,
      });
    }
    case "inbox":
      return inboxTile(ctx.inbox.summary, {
        now: ctx.now,
        flash: ctx.flash?.get(key.id) ?? null,
        cycle: ctx.inbox.cycle,
        clockStepS: ctx.clockStepS ?? 1,
      });
    case "limit5h":
      return limitTile(
        "5h",
        limits.fiveHour,
        limits.auth,
        ctx.now,
        ctx.timeZone,
        limits.noWindow.includes("five_hour"),
        loginLeft(limits.loginExpiresAt, ctx.now),
      );
    case "limitWeek":
      return limitTile(
        "Week",
        limits.sevenDay,
        limits.auth,
        ctx.now,
        ctx.timeZone,
        limits.noWindow.includes("seven_day"),
        loginLeft(limits.loginExpiresAt, ctx.now),
      );
    case "extra":
      return extraTile(limits.extra, limits.auth, ctx.timeZone);
    case "status":
      return statusTile(state, ctx.expanded?.has(key.id) ?? false, ctx.platform);
    case "home":
      if (key.back) return { kind: "back" };
      return {
        ...homeTile(state.sessions, { ...ctx, breath: breathAt(ctx.now) }),
        health: homeHealth(state, ctx.platform),
      };
    case "credits":
      return { kind: "credits" };
  }
}
