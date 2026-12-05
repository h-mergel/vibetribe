import { homedir } from "node:os";
import { join } from "node:path";
import streamDeck from "@elgato/streamdeck";
import {
  createFileLog,
  createGitlabClient,
  dataDirOf,
  isProcessAlive,
  pipelinesFilePorts,
  windowsHubConfig,
  wslDistro,
  wslHome,
  wslIsRunning,
} from "@vibetribe/hub";
import { isObj } from "@vibetribe/protocol";
import { ensureToken } from "@vibetribe/reporter/setup";
import { registerActions } from "./actions";
import { parseMaxFrames, parseVariant, type RunningVibeTribe, startVibeTribe } from "./compose";
import { GitlabController } from "./gitlab/controller";
import { followGitlab, GITLAB_SETTINGS_KEY } from "./gitlab/settings";
import { GitlabTokenStore, nodeTokenFs, powershellRunner } from "./gitlab/token-store";
import { onInspectorMessage } from "./inspector-router";
import { createRundll32Opener } from "./jump/opener";
import { watchParent } from "./parent";
import { createSdkSurface } from "./sdk/surface";
import { followPreferPinned } from "./settings";
import { SetupController } from "./setup/controller";
import { windowsSetup } from "./setup/windows";
import { runProcess, wslHookState, wslSetup } from "./setup/wsl";

declare const __REPORTER_SOURCE__: string;

// Spec §11.1: our logs live under %APPDATA%\vibetribe\logs, never in the plugin directory.
const log = createFileLog(join(dataDirOf(), "logs"), "plugin");
const describe = (err: unknown): string =>
  err instanceof Error ? (err.stack ?? String(err)) : String(err);

let app: RunningVibeTribe | null = null;
let started = false;

/** The hub listens before the SDK connects: a failed startup must not linger holding the port. */
async function abortStartup(err: unknown): Promise<never> {
  log(`startup failed: ${describe(err)}`);
  await app?.stop().catch((e) => log(`stop failed: ${describe(e)}`));
  process.exit(1);
}

// After startup nothing may end the plugin; before it, the SDK reports a refused connection only
// as an uncaught error, which would otherwise leave a hub without a deck behind it.
process.on("uncaughtException", (err) => {
  log(`uncaught exception: ${describe(err)}`);
  if (!started) void abortStartup(err);
});
process.on("unhandledRejection", (err) => {
  log(`unhandled rejection: ${describe(err)}`);
  if (!started) void abortStartup(err);
});

/** VibeTribe's own token next to the port file; settings.json is only touched by a setup click. */
function hubToken(home: string): string | null {
  try {
    return ensureToken(join(home, ".vibetribe", "token"), log);
  } catch (err) {
    log(`token not created: ${describe(err)}`);
    return null;
  }
}

try {
  const home = homedir();
  const token = hubToken(home);
  const { config, summary, wslSource, signIn } = await windowsHubConfig({ log, token });
  const variant = parseVariant(process.env.VIBETRIBE_VARIANT);
  app = await startVibeTribe({
    surface: createSdkSurface(streamDeck, log),
    hub: config,
    // the SDK's openUrl refuses claude:// links: rundll32 opens them
    opener: createRundll32Opener(log),
    log,
    maxFramesPerSecond: parseMaxFrames(process.env.VIBETRIBE_MAX_FRAMES),
    variant,
    ...(signIn ? { signIn } : {}),
  });
  const running = app;
  const reporterPath = join(home, ".vibetribe", "reporter.mjs");
  let wslHomeLookup: ReturnType<typeof wslHome> | null = null;
  const setup = new SetupController({
    windows: windowsSetup({
      home,
      reporterSource: __REPORTER_SOURCE__,
      nodePath: process.execPath,
      nodeVersion: process.versions.node,
      log,
    }),
    // never awaited before connect(): wsl.exe can take seconds right after login
    findDistro: () => wslDistro(),
    wslFound: (distro) => {
      log(`wsl: ${distro}`);
      running.hub.addSource(wslSource(distro));
    },
    wslState: (distro) => {
      // no cache on the running check: a setup click may just have started the distribution
      wslHomeLookup ??= wslHome(distro, wslIsRunning(distro, 0));
      return wslHookState(distro, wslHomeLookup, __REPORTER_SOURCE__);
    },
    wsl: (distro, mode) =>
      wslSetup(distro, reporterPath, mode, runProcess, process.env.VIBETRIBE_WSL_USER),
    publish: (view) =>
      void streamDeck.ui
        .sendToPropertyInspector(view)
        .catch((err) => log(`setup view not sent: ${String(err)}`)),
    hub: running.hub.hub,
    now: Date.now,
    log,
  });
  const gitlab = new GitlabController({
    hub: running.hub,
    tokens: new GitlabTokenStore({
      path: join(home, ".vibetribe", "gitlab-token"),
      run: powershellRunner(),
      fs: nodeTokenFs(),
      log,
    }),
    storage: pipelinesFilePorts(),
    publish: (view) =>
      void streamDeck.ui
        .sendToPropertyInspector({ gitlab: view })
        .catch(() => log("gitlab view not sent")),
    // only the GitLab part changes; everything else the inspector saved stays as it is
    writeSettings: async (s) => {
      const current = await streamDeck.settings.getGlobalSettings();
      await streamDeck.settings.setGlobalSettings({
        ...(isObj(current) ? current : {}),
        [GITLAB_SETTINGS_KEY]: s,
      });
    },
    client: (origin, token) => createGitlabClient({ origin, token }),
    log,
  });
  gitlab.watch();
  setup.refresh();
  registerActions(app);
  // spec §8: one way in for the inspector, routed by message kind; payloads are never logged
  streamDeck.ui.onSendToPlugin((ev) =>
    onInspectorMessage(
      ev,
      {
        setup: (p) => void setup.handle(p),
        gitlab: (p) => void gitlab.handle(p),
      },
      log,
    ),
  );
  streamDeck.ui.onDidAppear(() => {
    setup.refresh();
    void gitlab.handle({ type: "refresh" });
  });
  await streamDeck.connect();
  started = true;
  followPreferPinned(streamDeck.settings, (on) => app?.setPreferPinned(on), log);
  followGitlab(
    streamDeck.settings,
    (s) => {
      app?.setGitlabOrigin(s.origin);
      void gitlab.apply(s);
    },
    log,
  );
  // Stream Deck does not always stop its plugins: an orphan would hold the hub port
  watchParent(process.ppid, isProcessAlive, () => {
    log("Stream Deck is gone: stopping");
    void (app?.stop() ?? Promise.resolve())
      .catch((e) => log(`stop failed: ${describe(e)}`))
      .finally(() => process.exit(0));
  });
  log(`plugin started: port ${app.port ?? "none"}, ${summary}, tiles ${variant}`);
} catch (err) {
  await abortStartup(err);
}
