/**
 * The GitLab part of `pnpm drift` (in WSL or on a Mac). Nothing is requested unless the GitLab settings say
 * on; the token is read through `GitlabTokenStore` and only used to build the client. Nothing here
 * prints the token, a project name or an address.
 */
import { spawn } from "node:child_process";
import { join } from "node:path";
import {
  type CheckResult,
  checkGitlab,
  createGitlabClient,
  type GitlabClient,
  skipped,
} from "@vibetribe/hub";
import type { GitlabSettings } from "../src/gitlab/settings";
import {
  GitlabTokenStore,
  nodeTokenFs,
  POWERSHELL_EXE,
  type PowershellSpawn,
  powershellRunner,
} from "../src/gitlab/token-store";
import type { GitlabTokens } from "../src/gitlab/tokens";

/**
 * Stream Deck keeps the plugin's global settings in its own store, not in a documented file, so
 * there is nothing to read from WSL: the GitLab check reports "settings not readable" rather
 * than guessing a path or a format.
 */
export const readGitlabSettings = (): GitlabSettings | null => null;

/** Windows PowerShell as WSL reaches it, standing in for the absolute Windows path. */
const wslPowershell =
  (spawnFn: PowershellSpawn): PowershellSpawn =>
  (file, args, options) =>
    spawnFn(
      file === POWERSHELL_EXE
        ? "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"
        : file,
      args,
      options,
    );

export async function gitlabDrift(o: {
  settings: GitlabSettings | null;
  /** %USERPROFILE% as a Linux path */
  home: string;
  store?: Pick<GitlabTokens, "load">;
  makeClient?: (origin: string, token: string) => GitlabClient;
}): Promise<CheckResult[]> {
  const { settings } = o;
  if (settings === null) return [skipped("gitlab", "settings not readable")];
  if (!settings.enabled) return checkGitlab({ client: null, projectId: null });
  const store =
    o.store ??
    new GitlabTokenStore({
      path: join(o.home, ".vibetribe", "gitlab-token"),
      run: powershellRunner({
        spawn: wslPowershell((file, args, options) => spawn(file, [...args], options)),
      }),
      fs: nodeTokenFs(),
      log: () => {},
    });
  const token = await store.load(settings.origin);
  if (token === null) return [skipped("gitlab", "no usable token")];
  const client = (o.makeClient ?? ((origin, t) => createGitlabClient({ origin, token: t })))(
    settings.origin,
    token,
  );
  return checkGitlab({ client, projectId: settings.projects[0] ?? null });
}
