import { join } from "node:path";
import type { DeckSurface, GlobalSettingsLike, PressKind } from "@vibetribe/deck";
import { errorName, isObj, isProcessAlive, textFilePorts, watchParent } from "@vibetribe/infra";
import {
  createGitlabClient,
  PipelinesBoard,
  type RunningPipelines,
  startPipelines,
} from "@vibetribe/pipelines";
import { CiDeck } from "./deck/deck";
import type { CiKeyPlacement } from "./deck/keys";
import type { CiCommand } from "./deck/press";
import { GitlabController } from "./gitlab/controller";
import { openGitlabPage } from "./gitlab/open";
import type { GitlabPanelView } from "./gitlab/panel";
import {
  followGitlab,
  GITLAB_SETTINGS_KEY,
  type GitlabSettings,
  GitlabSettingsCopy,
} from "./gitlab/settings";
import type { GitlabTokens } from "./gitlab/tokens";
import { routeInspector } from "./inspector-router";

/** Breathing needs 4 frames per second; every tick also re-reads the state, so time alone turns a key stale. */
export const TICK_MS = 250;

export interface CiController {
  keyAppeared(p: CiKeyPlacement): void;
  keyDisappeared(id: string): void;
  press(id: string, kind: PressKind): void;
}

/** The SDK's global settings, also written: only the GitLab part changes. */
export interface CiGlobalSettings extends GlobalSettingsLike {
  setGlobalSettings(settings: Record<string, unknown>): Promise<void>;
}

export interface CiOptions {
  surface: DeckSurface;
  /** `pipelines.json` and `gitlab-settings.json` live here */
  dataDir: string;
  tokens: GitlabTokens;
  settings: CiGlobalSettings;
  /** to the open property inspector; must not throw */
  publish(view: GitlabPanelView): void;
  log: (line: string) => void;
  now: () => number;
  tickMs?: number;
  /** default: the process that started the plugin is still alive */
  parentAlive?: () => boolean;
  /** called once after the plugin stopped because its parent is gone */
  onParentGone?: () => void;
  createClient?: typeof createGitlabClient;
}

export interface RunningCi extends CiController {
  deck: CiDeck;
  /** Reads the saved settings, then follows them; call once after `streamDeck.connect()`. */
  followSettings(): void;
  /** One `sendToPlugin` payload; never throws. */
  inspector(msg: unknown): void;
  inspectorAppeared(): void;
  stop(): void;
}

const later = (ms: number, f: () => void) => {
  const t = setTimeout(f, ms);
  return { cancel: () => clearTimeout(t) };
};

export function composeCi(o: CiOptions): RunningCi {
  const { log, now } = o;
  const createClient = o.createClient ?? createGitlabClient;
  const board = new PipelinesBoard({ onListenerError: () => log("pipelines listener failed") });
  const pipelines: RunningPipelines = startPipelines({ board, log, now, later, createClient });
  // a copy outside Stream Deck, which once lost its global settings across a Windows restart
  const copyPath = join(o.dataDir, "gitlab-settings.json");
  const copy = new GitlabSettingsCopy(textFilePorts(copyPath), log, copyPath);
  const writeGitlab = async (s: GitlabSettings): Promise<void> => {
    const current = await o.settings.getGlobalSettings();
    await o.settings.setGlobalSettings({
      ...(isObj(current) ? current : {}),
      [GITLAB_SETTINGS_KEY]: s,
    });
  };
  const controller = new GitlabController({
    pipelines,
    board,
    tokens: o.tokens,
    storage: textFilePorts(join(o.dataDir, "pipelines.json")),
    publish: o.publish,
    // Stream Deck does not echo the plugin's own writes, so the copy follows them here
    writeSettings: async (s) => {
      await writeGitlab(s);
      await copy.remember(s);
    },
    client: (origin, token) => createClient({ origin, token }),
    now,
    later,
    log,
  });
  const unwatchView = controller.watch();
  const deck = new CiDeck({
    send: (id, image) => o.surface.setImage(id, image),
    state: (t) => board.state(t),
    hasToken: () => controller.hasToken(),
    log,
  });

  let stopped = false;
  /** pipeline keys open pages only on this origin; null until the settings are read */
  let origin: string | null = null;

  const step = async (what: string, fn: () => Promise<unknown>): Promise<void> => {
    try {
      await fn();
    } catch {
      log(`${what} failed`);
    }
  };
  /** The failed job (or the pipeline), opened only on the configured origin; the address never reaches the log. */
  const openPipeline = async (unitId: string): Promise<void> => {
    const api = pipelines.api;
    if (api === null) {
      log("open_pipeline: not polling");
      return;
    }
    let url: string | null;
    try {
      url = await api.targetUrl(unitId);
    } catch {
      log("open_pipeline target failed");
      return;
    }
    if (url === null) {
      log("open_pipeline: no target");
      return;
    }
    let opened: boolean;
    try {
      opened = !stopped && openGitlabPage(o.surface, url, origin ?? "", log);
    } catch {
      log("open_pipeline open failed");
      return;
    }
    if (!opened) return;
    await step("open_pipeline seen", () => api.seen(unitId));
    await step("open_pipeline refresh", () => api.refreshUnit(unitId));
  };

  const execute = (cmd: CiCommand): void => {
    switch (cmd.type) {
      case "open_pipeline":
        void openPipeline(cmd.unitId);
        break;
      case "pipeline_seen": {
        const api = pipelines.api;
        if (api === null) log("pipeline_seen: not polling");
        else void step("pipeline_seen", () => api.seen(cmd.unitId));
        break;
      }
      case "switch_profile":
        o.surface.switchProfile(cmd.keyId, cmd.device, cmd.profile);
        break;
      case "no_profile":
        log(`key ${cmd.keyId}: no bundled profile for device ${cmd.device}`);
        o.surface.showAlert(cmd.keyId);
        break;
    }
  };
  const guarded = (what: string, fn: () => void): void => {
    try {
      fn();
    } catch (err) {
      log(`${what} failed: ${errorName(err)}`);
    }
  };
  const timer = setInterval(
    () => guarded("deck tick", () => deck.render(now())),
    o.tickMs ?? TICK_MS,
  );

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    unwatchParent();
    unwatchView();
    controller.stop();
    pipelines.stop();
  };
  const parentAlive = o.parentAlive;
  const unwatchParent = watchParent(
    process.ppid,
    parentAlive ? () => parentAlive() : isProcessAlive,
    () => {
      log("Stream Deck is gone: stopping");
      stop();
      o.onParentGone?.();
    },
  );

  return {
    deck,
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
        if (stopped) return;
        for (const cmd of deck.press(id, kind, now())) guarded(cmd.type, () => execute(cmd));
      }),
    followSettings: () => {
      if (stopped) return;
      followGitlab(
        o.settings,
        (s) => {
          origin = s.origin;
          void controller.apply(s);
        },
        log,
        { copy, restore: writeGitlab },
      );
    },
    inspector: (msg) => {
      if (stopped) return;
      routeInspector(
        msg,
        {
          gitlab: (r) => void controller.handle(r),
          refresh: () => void controller.handle({ type: "refresh" }),
        },
        log,
      );
    },
    inspectorAppeared: () => {
      if (!stopped) void controller.handle({ type: "refresh" });
    },
    stop,
  };
}
