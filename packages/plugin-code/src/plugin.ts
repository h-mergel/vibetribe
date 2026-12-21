import { homedir } from "node:os";
import { join } from "node:path";
import streamDeck from "@elgato/streamdeck";
import { createSdkSurface } from "@vibetribe/deck";
import { hubPlatform, wslDistro, wslHome, wslIsRunning } from "@vibetribe/hub";
import { createFileLog, isProcessAlive, platformOf, watchParent } from "@vibetribe/infra";
import { ensureToken } from "@vibetribe/reporter/setup";
import { registerActions } from "./actions";
import { type RunningVibeTribe, startVibeTribe } from "./compose";
import { parseMaxFrames, parseVariant } from "./env";
import { onInspectorMessage } from "./inspector-router";
import { followOpencodeWeb } from "./opencode-web";
import { pluginPlatform } from "./platform";
import { followPreferPinned } from "./settings";
import { SetupController } from "./setup/controller";
import { runProcess, wslHookState, wslSetup } from "./setup/wsl";

declare const __REPORTER_SOURCE__: string;
declare const __OPENCODE_SOURCE__: string;

const home = homedir();
const chosen = platformOf(process.platform, process.env);
const hub = hubPlatform(chosen.platform, process.env, home);
const platform = pluginPlatform(hub);
// Spec §11.1: our logs live in the platform's data folder, never in the plugin directory.
const log = createFileLog(join(hub.dataDir, "logs"), "plugin");
if (chosen.warning) log(chosen.warning);
const describe = (err: unknown): string =>
  err instanceof Error ? (err.stack ?? String(err)) : String(err);

const WSL_STATE_RETRY_MS = 60_000;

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

/** A setup message on a platform without hook setup: dropped, one line, no payload. */
const droppedSetup = (): void => log(`inspector setup message dropped on ${hub.name}`);

try {
  const token = hubToken(home);
  const { config, summary, wslSource, signIn } = await hub.hubConfig(log, token);
  const variant = parseVariant(process.env.VIBETRIBE_VARIANT);
  const opener = platform.opener(log);
  app = await startVibeTribe({
    surface: createSdkSurface(streamDeck, log),
    hub: config,
    ...(opener ? { opener } : {}),
    log,
    maxFramesPerSecond: parseMaxFrames(process.env.VIBETRIBE_MAX_FRAMES),
    variant,
    platform: hub.name,
    ...(signIn ? { signIn } : {}),
  });
  const running = app;
  const reporterPath = join(home, ".vibetribe", "reporter.mjs");
  let wslHomeLookup: ReturnType<typeof wslHome> | null = null;
  const host = platform.setup({ home, log });
  const setup = host
    ? new SetupController({
        host,
        // never awaited before connect(): wsl.exe can take seconds right after login
        findDistro: () => (hub.wsl && wslSource ? wslDistro() : Promise.resolve(null)),
        wslFound: (distro) => {
          log(`wsl: ${distro}`);
          if (wslSource) running.hub.addSource(wslSource(distro));
        },
        wslState: (distro) => {
          // no cache on the running check: a setup click may just have started the distribution
          wslHomeLookup ??= wslHome(distro, wslIsRunning(distro, 0));
          return wslHookState(distro, wslHomeLookup, {
            reporter: __REPORTER_SOURCE__,
            opencode: __OPENCODE_SOURCE__,
          });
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
      })
    : null;
  setup?.refresh();
  setInterval(() => setup?.retryWslState(), WSL_STATE_RETRY_MS).unref();
  registerActions(app);
  const publishPlatform = (): void =>
    void streamDeck.ui
      .sendToPropertyInspector({ platform: platform.inspector })
      .catch(() => log("platform view not sent"));
  // spec §8: one way in for the inspector, routed by message kind; payloads are never logged
  streamDeck.ui.onSendToPlugin((ev) =>
    onInspectorMessage(ev, setup ? (p) => void setup.handle(p) : droppedSetup, log),
  );
  streamDeck.ui.onDidAppear(() => {
    publishPlatform();
    setup?.refresh();
  });
  await streamDeck.connect();
  started = true;
  publishPlatform();
  followPreferPinned(streamDeck.settings, (on) => app?.setPreferPinned(on), log);
  followOpencodeWeb(streamDeck.settings, (o) => app?.setOpencodeWeb(o), log);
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
