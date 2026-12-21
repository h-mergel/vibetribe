import { dataDirFor, type Platform } from "@vibetribe/infra";
import { windowsHubConfig } from "./compose";
import { macHubConfig } from "./compose-mac";
import type { HubConfig } from "./runtime";
import type { SessionSource } from "./sessions/sources";

/** Everything platform-dependent that the standalone hub needs, chosen once at the start. */
export interface HubPlatform {
  name: Platform;
  /** Logs and the hub's own files live here. */
  dataDir: string;
  /** What to print when the ingress token is missing. */
  tokenHint: string;
  /** Whether WSL sessions can join (call `wslDistro`, then `wslSource`). */
  wsl: boolean;
  hubConfig(
    log: (line: string) => void,
    token: string | null,
  ): Promise<{
    config: HubConfig;
    summary: string;
    signIn: (() => boolean) | null;
    wslSource: ((distro: string) => SessionSource) | null;
  }>;
}

export function hubPlatform(name: Platform, env: NodeJS.ProcessEnv, home: string): HubPlatform {
  if (name === "mac") {
    return {
      name,
      dataDir: dataDirFor(name, env, home),
      tokenHint:
        "VibeTribe: no token at ~/.vibetribe/token, start the Stream Deck plugin once first\n",
      wsl: false,
      hubConfig: async (log, token) => ({
        ...(await macHubConfig({ log, token, env, home })),
        wslSource: null,
      }),
    };
  }
  return {
    name,
    dataDir: dataDirFor(name, env, home),
    tokenHint:
      "VibeTribe: no token at %USERPROFILE%\\.vibetribe\\token, run `node reporter.mjs setup` first\n",
    wsl: true,
    hubConfig: (log, token) => windowsHubConfig({ log, token, env, home }),
  };
}
