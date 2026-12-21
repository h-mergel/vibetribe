/**
 * `pnpm drift ci` (in WSL, or natively on a Mac): checks, read-only, whether GitLab's replies still
 * have the shape VibeTribe CI expects, with the address and projects of `gitlab-settings.json` and
 * the stored token. One line per check, exit code 1 on drift. Never prints the token, the address,
 * a project or a user.
 */
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type CheckResult,
  dataDirFor,
  formatResult,
  hasDrift,
  isObj,
  type Platform,
  platformOf,
  readText,
  skipped,
  windowsHome,
} from "@vibetribe/infra";
import { checkGitlab, createGitlabClient, type GitlabClient } from "@vibetribe/pipelines";
import { GITLAB_SETTINGS_KEY, type GitlabSettings, gitlabSettingsOf } from "../src/gitlab/settings";
import {
  GitlabTokenStore,
  nodeTokenFs,
  POWERSHELL_EXE,
  type PowershellSpawn,
  powershellRunner,
  type RunPowerShell,
} from "../src/gitlab/token-store";
import type { GitlabTokens } from "../src/gitlab/tokens";
import { gitlabTokensFor } from "../src/platform";

/** The copy CI keeps in `dataDir`; null when it is missing or not a JSON object. A saved `enabled` is ignored. */
export function readGitlabSettings(dataDir: string): GitlabSettings | null {
  const text = readText(join(dataDir, "gitlab-settings.json"));
  if (text === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  return isObj(raw) ? gitlabSettingsOf({ [GITLAB_SETTINGS_KEY]: raw }) : null;
}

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

/** Drift is read-only: a blob the plugin would discard stays on disk and reads as no token. */
function tokensFor(
  platform: Platform,
  home: string,
  run: RunPowerShell | undefined,
): Pick<GitlabTokens, "load"> {
  if (platform === "mac") return gitlabTokensFor("mac", home, () => {});
  return new GitlabTokenStore({
    path: join(home, ".vibetribe", "gitlab-token"),
    run:
      run ??
      powershellRunner({
        spawn: wslPowershell((file, args, options) => spawn(file, [...args], options)),
      }),
    fs: { read: nodeTokenFs().read, write: async () => {}, remove: async () => {} },
    log: () => {},
  });
}

/** CI polls whenever a token is stored, so this checks whenever one is: there is no off. */
export async function gitlabDrift(o: {
  settings: GitlabSettings | null;
  platform: Platform;
  /** %USERPROFILE% as a Linux path on the Windows side, the Mac's home on a Mac */
  home: string;
  store?: Pick<GitlabTokens, "load">;
  run?: RunPowerShell;
  makeClient?: (origin: string, token: string) => GitlabClient;
}): Promise<CheckResult[]> {
  const { settings } = o;
  if (settings === null) return [skipped("gitlab", "settings not readable")];
  const store = o.store ?? tokensFor(o.platform, o.home, o.run);
  const token = await store.load(settings.origin).catch(() => null);
  if (token === null) return [skipped("gitlab", "no usable token")];
  const client = (o.makeClient ?? ((origin, t) => createGitlabClient({ origin, token: t })))(
    settings.origin,
    token,
  );
  return checkGitlab({ client, projectId: settings.projects[0] ?? null });
}

async function main(): Promise<CheckResult[]> {
  const { platform } = platformOf(process.platform, process.env);
  const home = platform === "mac" ? homedir() : windowsHome();
  // WSL has no %APPDATA%: the Windows side's folder follows from its profile
  const dataDir = dataDirFor(platform, {}, home);
  return gitlabDrift({ settings: readGitlabSettings(dataDir), platform, home });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().then(
    (results) => {
      for (const r of results) process.stdout.write(`${formatResult(r)}\n`);
      process.exitCode = hasDrift(results) ? 1 : 0;
    },
    (err) => {
      process.stderr.write(`drift: ${String(err)}\n`);
      process.exitCode = 2;
    },
  );
}
