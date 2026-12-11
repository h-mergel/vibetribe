import { join } from "node:path";
import { execQuiet, type HubPlatform, keychainStatus, type Platform } from "@vibetribe/hub";
import { KeychainTokenStore } from "./gitlab/keychain-store";
import { GitlabTokenStore, nodeTokenFs, powershellRunner } from "./gitlab/token-store";
import type { GitlabTokens } from "./gitlab/tokens";
import { createMacOpener } from "./jump/open-mac";
import { createRundll32Opener, type JumpOpener } from "./jump/opener";
import { type HostSetup, type HostSetupPlatform, hostSetup } from "./setup/host";

declare const __REPORTER_SOURCE__: string;
declare const __OPENCODE_SOURCE__: string;

type Log = (line: string) => void;

/** Everything platform-dependent that the plugin wires, chosen once at the start. */
export interface PluginPlatform {
  hub: HubPlatform;
  /** undefined: no way to open a jump link (the composition logs it and returns `failed`) */
  opener(log: Log): JumpOpener | undefined;
  /** Claude Code's hooks on this user; null: no hook setup on this platform */
  setup(deps: { home: string; log: Log }): HostSetup | null;
  /** the GitLab token at rest; null: GitLab pipelines are not offered on this platform */
  gitlabTokens(home: string, log: Log): GitlabTokens | null;
  /** sent to the property inspector, which hides the sections this platform lacks */
  inspector: { platform: Platform; hooks: boolean; gitlab: boolean };
}

/** The hooks run a copy of the Node running the plugin (Stream Deck's). */
function setupFor(platform: HostSetupPlatform, home: string, log: Log): HostSetup {
  return hostSetup({
    platform,
    home,
    reporterSource: __REPORTER_SOURCE__,
    opencodeSource: __OPENCODE_SOURCE__,
    nodePath: process.execPath,
    nodeVersion: process.versions.node,
    log,
  });
}

export function pluginPlatform(hub: HubPlatform): PluginPlatform {
  if (hub.name === "mac") {
    return {
      hub,
      opener: (log) => createMacOpener(log),
      setup: ({ home, log }) => setupFor("darwin", home, log),
      // built only when asked for; nothing runs until a token is saved, loaded or cleared
      gitlabTokens: (_home, log) =>
        new KeychainTokenStore({ isUnlocked: keychainStatus(), exec: execQuiet(), log }),
      inspector: { platform: "mac", hooks: true, gitlab: true },
    };
  }
  return {
    hub,
    // the SDK's openUrl refuses claude:// links: rundll32 opens them
    opener: (log) => createRundll32Opener(log),
    setup: ({ home, log }) => setupFor("win32", home, log),
    gitlabTokens: (home, log) =>
      new GitlabTokenStore({
        path: join(home, ".vibetribe", "gitlab-token"),
        run: powershellRunner(),
        fs: nodeTokenFs(),
        log,
      }),
    inspector: { platform: "windows", hooks: true, gitlab: true },
  };
}
