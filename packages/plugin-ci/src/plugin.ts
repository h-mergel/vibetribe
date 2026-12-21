import { homedir } from "node:os";
import { join } from "node:path";
import streamDeck from "@elgato/streamdeck";
import { createSdkSurface } from "@vibetribe/deck";
import { createFileLog, dataDirFor, errorName, platformOf } from "@vibetribe/infra";
import { registerActions } from "./actions";
import { composeCi, type RunningCi } from "./compose";
import { gitlabTokensFor } from "./platform";

type SdkSettings = Parameters<typeof streamDeck.settings.setGlobalSettings>[0];

const home = homedir();
const chosen = platformOf(process.platform, process.env);
const dataDir = dataDirFor(chosen.platform, process.env, home);
// our logs live in the platform's data folder, never in the plugin directory (DRM)
const log = createFileLog(join(dataDir, "logs"), "ci");
if (chosen.warning) log(chosen.warning);

let app: RunningCi | null = null;
let started = false;

/** Before any token is read; later errors could quote a GitLab address, so only their name is logged. */
function abortStartup(err: unknown): never {
  log(`startup failed: ${err instanceof Error ? (err.stack ?? String(err)) : String(err)}`);
  app?.stop();
  process.exit(1);
}

// before startup the SDK reports a refused connection only as an uncaught error
process.on("uncaughtException", (err) => {
  if (!started) abortStartup(err);
  log(`uncaught exception: ${errorName(err)}`);
});
process.on("unhandledRejection", (err) => {
  if (!started) abortStartup(err);
  log(`unhandled rejection: ${errorName(err)}`);
});

try {
  const running = composeCi({
    surface: createSdkSurface(streamDeck, log),
    dataDir,
    tokens: gitlabTokensFor(chosen.platform, home, log),
    settings: {
      getGlobalSettings: () => streamDeck.settings.getGlobalSettings(),
      onDidReceiveGlobalSettings: (l) => streamDeck.settings.onDidReceiveGlobalSettings(l),
      // only GitlabSettings and what Stream Deck gave back go in: all JSON
      setGlobalSettings: (s) => streamDeck.settings.setGlobalSettings(s as SdkSettings),
    },
    publish: (view) =>
      void streamDeck.ui
        .sendToPropertyInspector({ gitlab: view })
        .catch(() => log("gitlab view not sent")),
    log,
    now: Date.now,
    onParentGone: () => process.exit(0),
  });
  app = running;
  registerActions(running);
  streamDeck.ui.onSendToPlugin((ev) => running.inspector(ev.payload));
  streamDeck.ui.onDidAppear(() => running.inspectorAppeared());
  await streamDeck.connect();
  started = true;
  running.followSettings();
  log("plugin started");
} catch (err) {
  abortStartup(err);
}
