import type { SessionView } from "@vibetribe/core";
import type { DeckSurface, PressKind } from "@vibetribe/deck";
import {
  type HubConfig,
  ingressError,
  type JumpRecord,
  type PollNowResult,
  type RunningHub,
  startHub,
} from "@vibetribe/hub";
import type { Platform } from "@vibetribe/infra";
import type { Variant } from "@vibetribe/render";
import { Deck } from "./deck/deck";
import type { KeyPlacement } from "./deck/keys";
import type { DeckCommand } from "./deck/press";
import { InboxOpens } from "./jump/inbox-opens";
import type { JumpOpener, JumpResult } from "./jump/opener";
import { jumpUrlFor } from "./jump/target";
import { isWebJump, openOpencodeWebPage } from "./opencode-web";
import { openWebPage, PLATFORM_DASHBOARD_URL, SIGN_IN_HELP_URL, USAGE_SETTINGS_URL } from "./web";

/** What the SDK actions call; everything behind it is pure and clocked by the composition. */
export interface DeckController {
  keyAppeared(p: KeyPlacement): void;
  keyDisappeared(id: string): void;
  press(id: string, kind: PressKind): void;
}

export interface VibeTribeOptions {
  surface: DeckSurface;
  hub: HubConfig;
  log: (line: string) => void;
  /** Opens jump links (spec §9). Absent: every jump is logged and fails, nothing is ever opened. */
  opener?: JumpOpener;
  now?: () => number;
  /** deck tick: breathing needs 4 frames per second (spec §5) */
  tickMs?: number;
  maxFramesPerSecond?: number;
  timeZone?: string;
  /** tile layout (VIBETRIBE_VARIANT); default comfortable */
  variant?: Variant;
  /** the status key's rows follow the platform (spec §6.10); default windows */
  platform?: Platform;
  /**
   * Opens `claude auth login` in a window of its own; false when it could not, for example without
   * a `claude`. False or absent (headless): a sign-in press opens the instructions.
   */
  signIn?: () => boolean;
}

export interface RunningVibeTribe extends DeckController {
  deck: Deck;
  hub: RunningHub;
  /** the hub's port; null while none could be bound */
  readonly port: number | null;
  /**
   * "Prefer pinned sessions": off, and until the first call, slots are assigned as if Claude
   * Desktop pinned nothing.
   */
  setPreferPinned(on: boolean): void;
  /**
   * The opencode web client origin (`webOriginOf`); opencode sessions in WSL open there. Null, and
   * until the first call: they have no jump target.
   */
  setOpencodeWeb(origin: string | null): void;
  stop(): Promise<void>;
}

export const TICK_MS = 250;

/**
 * Time-derived state (stale windows, no-signal, source health, resets) changes without a hub event,
 * so the tick re-reads the hub state at least this often.
 */
export const REFRESH_MS = 1_000;

/** Jumps kept for the mirror on /debug/keys. */
export const JUMP_LOG_SIZE = 10;

/** Sessions whose last jump is remembered for an inbox landing; also caps the inbox jumps kept for the focus. */
export const LAST_JUMP_CAP = 100;

/** The log line for one refresh_usage press: every press shows whether it polled, and why not. */
export function pollNowLine(r: PollNowResult): string {
  if (r.started) return "refresh_usage: polling";
  if (r.reason === "recent") {
    return `refresh_usage: ignored (last poll ${Math.round((r.sinceLastMs ?? 0) / 1000)} s ago)`;
  }
  return `refresh_usage: ignored (${r.reason})`;
}

/** Composition root shared by the plugin and the headless mode: hub + deck + loops, no SDK. */
export async function startVibeTribe(o: VibeTribeOptions): Promise<RunningVibeTribe> {
  const now = o.now ?? Date.now;
  const log = o.log;
  /** read by the deck's links and by `jump` alike, so a press opens what its link named */
  let opencodeWeb: string | null = null;
  const deck = new Deck({
    send: (id, image) => o.surface.setImage(id, image),
    maxFramesPerSecond: o.maxFramesPerSecond,
    timeZone: o.timeZone,
    log,
    ...(o.variant ? { variant: o.variant } : {}),
    platform: o.platform,
    jumpUrl: (v) => jumpUrlFor(v, opencodeWeb),
  });
  const jumps: JumpRecord[] = [];
  /** last jump result per session id, so an inbox landing never counts a failed jump as seen */
  const lastJump = new Map<string, JumpResult | "pending" | "no_target">();
  const inboxOpens = new InboxOpens(LAST_JUMP_CAP);
  const record = (session: SessionView, url: string | null, result: JumpRecord["result"]) => {
    jumps.push({ at: now(), session: session.id, title: session.title, url, result });
    if (jumps.length > JUMP_LOG_SIZE) jumps.splice(0, jumps.length - JUMP_LOG_SIZE);
  };
  const opener: JumpOpener = o.opener ?? {
    open: async (url) => {
      log(`jump not opened (no opener): ${url}`);
      return "failed";
    },
  };
  const running = await startHub({
    ...o.hub,
    now: o.hub.now ?? now,
    focus: inboxOpens.filter(o.hub.focus),
    log,
    mirror: () => ({ ...deck.mirror(now()), jumps: [...jumps] }),
  });
  const { hub } = running;

  // Hub.drainRemovals contract: the consumer drains on every change, before syncing slots.
  let stopped = false;
  let refreshedAt = Number.NEGATIVE_INFINITY;
  /** null until the saved setting is known: the pins wait for it */
  let preferPinned: boolean | null = null;
  const refresh = (): void => {
    refreshedAt = now();
    try {
      const state = hub.state(now());
      const pins = preferPinned === true ? state.pins : [];
      deck.update({ ...state, pins }, hub.drainRemovals(), now());
    } catch (err) {
      log(`deck update failed: ${String(err)}`);
    }
  };
  const off = hub.onChange(refresh);
  refresh();

  // bounded: only the latest sessions matter for a landing 5 s later
  const setLastJump = (id: string, result: JumpResult | "pending" | "no_target"): void => {
    lastJump.delete(id);
    lastJump.set(id, result);
    if (lastJump.size > LAST_JUMP_CAP) lastJump.delete(lastJump.keys().next().value ?? "");
  };

  /** Spec §9, §4.4 (a): open the link; a jump that did not fail marks a slot's session seen. */
  const jump = async (session: SessionView, url: string, markSeen: boolean): Promise<void> => {
    let result: JumpResult = "failed";
    setLastJump(session.id, "pending");
    if (!markSeen && session.hostSessionId !== null) inboxOpens.note(session.hostSessionId, now());
    try {
      if (isWebJump(url))
        result = openOpencodeWebPage(o.surface, url, opencodeWeb ?? "", log) ? "opened" : "failed";
      else result = await opener.open(url);
    } catch (err) {
      log(`jump failed: ${String(err)}`);
    }
    log(`jump to ${session.id}: ${isWebJump(url) ? "opencode web" : url} (${result})`);
    record(session, url, result);
    setLastJump(session.id, result);
    if (stopped || result === "failed" || !markSeen) return;
    try {
      hub.markSeen(session, now());
    } catch (err) {
      log(`seen after jump failed: ${String(err)}`);
    }
  };

  const execute = (cmd: DeckCommand): void => {
    switch (cmd.type) {
      case "seen":
        hub.markSeen(cmd.session, now());
        break;
      case "open_debug":
        if (running.port === null) log(`open_debug skipped: ${ingressError(running, now())}`);
        else o.surface.openUrl(`http://127.0.0.1:${running.port}/debug`);
        break;
      case "refresh_usage":
        log(pollNowLine(running.pollNow()));
        break;
      case "open_usage":
        // same path as /debug: the Stream Deck app opens the page; headless only records it
        if (openWebPage(o.surface, USAGE_SETTINGS_URL, log))
          log(`open_usage: ${USAGE_SETTINGS_URL}`);
        break;
      case "open_credits":
        if (openWebPage(o.surface, PLATFORM_DASHBOARD_URL, log))
          log(`open_credits: ${PLATFORM_DASHBOARD_URL}`);
        break;
      case "open_sign_in":
        // the login window first; the instructions when there is no CLI to start
        if (o.signIn?.()) log("open_sign_in: claude auth login");
        else if (openWebPage(o.surface, SIGN_IN_HELP_URL, log))
          log(`open_sign_in: ${SIGN_IN_HELP_URL}`);
        break;
      case "switch_profile":
        o.surface.switchProfile(cmd.keyId, cmd.device, cmd.profile);
        break;
      case "no_profile":
        log(`key ${cmd.keyId}: no bundled profile for device ${cmd.device}`);
        o.surface.showAlert(cmd.keyId);
        break;
      case "jump":
        void jump(cmd.session, cmd.url, cmd.markSeen);
        break;
      case "no_target":
        log(`jump: ${cmd.session.id} (${cmd.session.badge}) has no jump target`);
        record(cmd.session, null, "no_target");
        setLastJump(cmd.session.id, "no_target");
        break;
      case "landed": {
        // spec §6.2: seen only after a jump that opened or was logged; pending, failed and no_target never mark
        const last = lastJump.get(cmd.session.id);
        if (last === "opened" || last === "logged") hub.markSeen(cmd.session, now());
        else log(`inbox landed on ${cmd.session.id}; not seen, the jump ${last ?? "did not run"}`);
        break;
      }
    }
  };
  const run = (cmds: DeckCommand[]): void => {
    for (const cmd of cmds) {
      try {
        execute(cmd);
      } catch (err) {
        log(`${cmd.type} failed: ${String(err)}`);
      }
    }
  };
  // every entry from the SDK or the timer is guarded: nothing may end the plugin
  const guarded = (what: string, fn: () => void): void => {
    try {
      fn();
    } catch (err) {
      log(`${what} failed: ${String(err)}`);
    }
  };
  const timer = setInterval(
    () =>
      guarded("deck tick", () => {
        if (now() - refreshedAt >= REFRESH_MS) refresh();
        run(deck.tick(now()));
      }),
    o.tickMs ?? TICK_MS,
  );
  let stopping: Promise<void> | null = null;

  return {
    deck,
    hub: running,
    get port() {
      return running.port;
    },
    keyAppeared: (p) =>
      guarded(`keyAppeared ${p.id}`, () => {
        if (!stopped) deck.keyAppeared(p, now());
      }),
    keyDisappeared: (id) =>
      guarded(`keyDisappeared ${id}`, () => {
        if (!stopped) deck.keyDisappeared(id, now());
      }),
    press: (id, kind) =>
      guarded(`press ${id}`, () => {
        if (!stopped) run(deck.press(id, kind, now()));
      }),
    setPreferPinned: (on) =>
      guarded("setPreferPinned", () => {
        if (stopped || on === preferPinned) return;
        preferPinned = on;
        log(`prefer pinned sessions: ${on ? "on" : "off"}`);
        refresh();
      }),
    setOpencodeWeb: (origin) =>
      guarded("setOpencodeWeb", () => {
        if (stopped || origin === opencodeWeb) return;
        if ((origin === null) !== (opencodeWeb === null))
          log(`opencode web client: ${origin === null ? "off" : "on"}`);
        opencodeWeb = origin;
      }),
    stop: () => {
      stopping ??= (async () => {
        stopped = true;
        clearInterval(timer);
        off();
        await running.stop();
      })();
      return stopping;
    },
  };
}
