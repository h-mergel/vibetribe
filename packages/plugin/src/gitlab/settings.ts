import { isObj } from "@vibetribe/protocol";
import type { GlobalSettingsLike } from "../settings";

/** The global setting holding the GitLab switch, address and projects (spec §8). */
export const GITLAB_SETTINGS_KEY = "gitlab";

export const GITLAB_DEFAULT_ORIGIN = "https://gitlab.com";

/** Never the token: that lives only in the DPAPI file. */
export type GitlabSettings = {
  enabled: boolean;
  /** `https://host[:port]`, no path, no trailing slash */
  origin: string;
  /** numeric project ids, each once */
  projects: number[];
};

/**
 * The `https` origin `value` names, or null. Only a bare origin is accepted (a trailing slash is
 * fine): no path, query, fragment or credentials.
 */
export function httpsOriginOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    // `new URL("https://h/?")` has an empty search; the raw text must not carry one either
    /[?#]/.test(value)
  ) {
    return null;
  }
  return url.origin;
}

/** The saved GitLab settings; anything missing or malformed is its default (off, gitlab.com, none). */
export function gitlabSettingsOf(globalSettings: unknown): GitlabSettings {
  const raw = isObj(globalSettings) ? globalSettings[GITLAB_SETTINGS_KEY] : undefined;
  const g = isObj(raw) ? raw : {};
  const ids = Array.isArray(g.projects) ? g.projects : [];
  const projects = [
    ...new Set(ids.filter((id): id is number => Number.isSafeInteger(id) && (id as number) > 0)),
  ];
  return {
    enabled: g.enabled === true,
    origin: httpsOriginOf(g.origin) ?? GITLAB_DEFAULT_ORIGIN,
    projects,
  };
}

/**
 * Follows the GitLab settings like `followPreferPinned`: the saved global settings once (call after
 * connect), then every change. A failed read is logged and applies the default (off).
 */
export function followGitlab(
  sd: GlobalSettingsLike,
  apply: (s: GitlabSettings) => void,
  log: (line: string) => void,
): void {
  sd.onDidReceiveGlobalSettings((ev) => apply(gitlabSettingsOf(ev.settings)));
  sd.getGlobalSettings().then(
    (settings) => apply(gitlabSettingsOf(settings)),
    (err) => {
      log(`global settings not read: ${String(err)}`);
      apply(gitlabSettingsOf(undefined));
    },
  );
}
