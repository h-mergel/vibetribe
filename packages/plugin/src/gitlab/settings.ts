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

/** Reads and replaces one text file; `load` gives null when there is none. */
export interface TextFilePorts {
  load(): Promise<string | null>;
  save(text: string): Promise<void>;
}

const isDefault = (s: GitlabSettings): boolean =>
  !s.enabled && s.origin === GITLAB_DEFAULT_ORIGIN && s.projects.length === 0;

/**
 * A copy of the GitLab settings outside Stream Deck (`%APPDATA%\vibetribe\gitlab-settings.json`).
 * Stream Deck has lost its global settings across a Windows restart once; the copy brings the
 * switch, address and projects back. Never the token. Failures are logged in fixed words.
 */
export class GitlabSettingsCopy {
  readonly #file: TextFilePorts;
  readonly #log: (line: string) => void;
  readonly #where: string | undefined;
  #saved: string | null = null;

  /** `where`: the copy's path, named in the log when there is no copy. */
  constructor(file: TextFilePorts, log: (line: string) => void, where?: string) {
    this.#file = file;
    this.#log = log;
    this.#where = where;
  }

  /** Saves `s` unless the copy already holds it. Never rejects. */
  async remember(s: GitlabSettings): Promise<void> {
    const text = JSON.stringify({ enabled: s.enabled, origin: s.origin, projects: s.projects });
    if (text === this.#saved) return;
    try {
      await this.#file.save(text);
      this.#saved = text;
    } catch {
      this.#log("gitlab settings copy not saved");
    }
  }

  /** The saved copy; null when there is none or it cannot be read, with the reason logged. Never rejects. */
  async recall(): Promise<GitlabSettings | null> {
    let text: string | null;
    try {
      text = await this.#file.load();
    } catch {
      this.#log("gitlab settings copy not read");
      return null;
    }
    if (text === null) {
      this.#log(
        `gitlab settings copy missing${this.#where === undefined ? "" : `: ${this.#where}`}`,
      );
      return null;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      // the length only: the reason, never the content
      this.#log(`gitlab settings copy not JSON (${text.length} chars)`);
      return null;
    }
    if (!isObj(raw)) {
      this.#log(
        `gitlab settings copy not an object (${Array.isArray(raw) ? "array" : raw === null ? "null" : typeof raw})`,
      );
      return null;
    }
    this.#saved = text;
    return gitlabSettingsOf({ [GITLAB_SETTINGS_KEY]: raw });
  }
}

/** With a copy: where it lives, and how the GitLab part goes back into Stream Deck. */
export interface GitlabKeep {
  copy: GitlabSettingsCopy;
  restore(s: GitlabSettings): Promise<void>;
}

/**
 * Follows the GitLab settings like `followPreferPinned`: the saved global settings once (call after
 * connect), then every change, one after the other. A failed read is logged and applies the
 * default (off). With `keep`, every GitLab part Stream Deck delivers is copied; settings without
 * one (lost) or a failed read apply the copy instead, and lost settings are written back.
 */
export function followGitlab(
  sd: GlobalSettingsLike,
  apply: (s: GitlabSettings) => void,
  log: (line: string) => void,
  keep?: GitlabKeep,
): void {
  let queue: Promise<void> = Promise.resolve();
  const take = async (settings: unknown, readFailed: boolean): Promise<void> => {
    const present = isObj(settings) && isObj(settings[GITLAB_SETTINGS_KEY]);
    if (keep === undefined) {
      apply(gitlabSettingsOf(settings));
      return;
    }
    // one line per delivery, switch state only, so a GitLab that comes up off can be traced
    if (present) {
      const s = gitlabSettingsOf(settings);
      log(`gitlab settings from Stream Deck: ${s.enabled ? "on" : "off"}`);
      apply(s);
      await keep.copy.remember(s);
      return;
    }
    const copy = await keep.copy.recall();
    const where = readFailed ? "not read from Stream Deck" : "missing in Stream Deck";
    log(`gitlab settings ${where}; copy: ${copy === null ? "none" : copy.enabled ? "on" : "off"}`);
    if (copy === null || isDefault(copy)) {
      apply(gitlabSettingsOf(undefined));
      return;
    }
    apply(copy);
    if (readFailed) return;
    try {
      await keep.restore(copy);
      log("gitlab settings missing in Stream Deck: restored from the copy");
    } catch {
      log("gitlab settings not restored");
    }
  };
  const enqueue = (settings: unknown, readFailed = false) => {
    queue = queue.then(() => take(settings, readFailed)).catch(() => log("gitlab settings failed"));
  };
  sd.onDidReceiveGlobalSettings((ev) => enqueue(ev.settings));
  sd.getGlobalSettings().then(
    (settings) => enqueue(settings),
    (err) => {
      log(`global settings not read: ${String(err)}`);
      enqueue(undefined, true);
    },
  );
}
