import { describe, expect, it, vi } from "vitest";
import {
  followGitlab,
  GITLAB_DEFAULT_ORIGIN,
  GITLAB_SETTINGS_KEY,
  type GitlabSettings,
  GitlabSettingsCopy,
  gitlabSettingsOf,
} from "../src/gitlab/settings";

const ORIGIN = "https://gl.example.com";
const SET: GitlabSettings = { enabled: true, origin: ORIGIN, projects: [7, 3] };
const DEFAULT: GitlabSettings = { enabled: true, origin: GITLAB_DEFAULT_ORIGIN, projects: [] };

/** The copy's file in memory; `saves` counts the writes. */
function memoryFile(text: string | null = null) {
  const file = {
    text,
    saves: 0,
    load: async () => file.text,
    save: async (t: string) => {
      file.saves++;
      file.text = t;
    },
  };
  return file;
}

function follow(o: {
  initial: () => Promise<unknown>;
  file: ReturnType<typeof memoryFile>;
  restore?: (s: GitlabSettings) => Promise<void>;
}) {
  const listeners: ((ev: { settings: unknown }) => void)[] = [];
  const applied: GitlabSettings[] = [];
  const restored: GitlabSettings[] = [];
  const lines: string[] = [];
  const log = (l: string) => lines.push(l);
  followGitlab(
    {
      getGlobalSettings: o.initial,
      onDidReceiveGlobalSettings: (l) => listeners.push(l),
    },
    (s) => applied.push(s),
    log,
    {
      copy: new GitlabSettingsCopy(o.file, log),
      restore:
        o.restore ??
        (async (s) => {
          restored.push(s);
        }),
    },
  );
  return { listeners, applied, restored, lines };
}

describe("gitlabSettingsOf", () => {
  it("defaults to gitlab.com without projects; a non-https or malformed origin falls back", () => {
    expect(GITLAB_SETTINGS_KEY).toBe("gitlab");
    expect(GITLAB_DEFAULT_ORIGIN).toBe("https://gitlab.com");
    expect(gitlabSettingsOf(undefined)).toEqual(DEFAULT);
    expect(gitlabSettingsOf({ gitlab: "on" })).toEqual(DEFAULT);
    expect(gitlabSettingsOf({ gitlab: { origin: `${ORIGIN}/`, projects: [3, 1] } })).toEqual({
      enabled: true,
      origin: ORIGIN,
      projects: [3, 1],
    });
    for (const origin of [
      "http://gl.example.com",
      "gl.example.com",
      `${ORIGIN}/group`,
      `${ORIGIN}?a=1`,
      "https://u:p@gl.example.com",
      7,
    ]) {
      expect(gitlabSettingsOf({ gitlab: { origin } }).origin).toBe(GITLAB_DEFAULT_ORIGIN);
    }
    // only positive integer ids, each once
    expect(gitlabSettingsOf({ gitlab: { projects: [1, "2", 1, -3, 2.5, 0, 9] } }).projects).toEqual(
      [1, 9],
    );
  });

  it("ignores the saved enabled value", () => {
    for (const enabled of [false, true, "false", undefined]) {
      expect(gitlabSettingsOf({ gitlab: { enabled, origin: ORIGIN } }).enabled).toBe(true);
    }
  });

  it("followGitlab without a copy applies the saved settings, then every change", async () => {
    const listeners: ((ev: { settings: unknown }) => void)[] = [];
    const applied: GitlabSettings[] = [];
    followGitlab(
      {
        getGlobalSettings: async () => ({ gitlab: { origin: ORIGIN, projects: [1] } }),
        onDidReceiveGlobalSettings: (l) => listeners.push(l),
      },
      (s) => applied.push(s),
      () => {},
    );
    await vi.waitFor(() => expect(applied).toHaveLength(1));
    listeners[0]?.({ settings: {} });
    await vi.waitFor(() =>
      expect(applied).toEqual([{ enabled: true, origin: ORIGIN, projects: [1] }, DEFAULT]),
    );
  });
});

describe("GitlabSettingsCopy", () => {
  it("saves only a change, and recalls what it saved", async () => {
    const file = memoryFile();
    const copy = new GitlabSettingsCopy(file, () => {});
    await copy.remember(SET);
    await copy.remember({ ...SET, projects: [7, 3] });
    expect(file.saves).toBe(1);
    expect(await new GitlabSettingsCopy(file, () => {}).recall()).toEqual(SET);
    await copy.remember(DEFAULT);
    expect(file.saves).toBe(2);
    expect(await copy.recall()).toEqual(DEFAULT);
  });

  it("an address change keeps enabled true in the copy", async () => {
    const file = memoryFile(JSON.stringify({ ...SET, enabled: false }));
    const f = follow({ initial: async () => ({}), file });
    await vi.waitFor(() => expect(f.applied).toEqual([SET]));
    f.listeners[0]?.({
      settings: { gitlab: { enabled: false, origin: "https://gitlab.h2k.test" } },
    });
    await vi.waitFor(() =>
      expect(JSON.parse(file.text ?? "null")).toEqual({
        enabled: true,
        origin: "https://gitlab.h2k.test",
        projects: [],
      }),
    );
  });

  it.each([
    ["{", "gitlab settings copy not JSON (1 chars)"],
    ["", "gitlab settings copy not JSON (0 chars)"],
    ["[]", "gitlab settings copy not an object (array)"],
    ['"on"', "gitlab settings copy not an object (string)"],
  ])("recalls nothing from a broken file %j, and says why", async (text, line) => {
    const lines: string[] = [];
    expect(
      await new GitlabSettingsCopy(memoryFile(text), (l) => lines.push(l)).recall(),
    ).toBeNull();
    expect(lines).toEqual([line]);
  });

  it("says where it looked when there is no copy", async () => {
    const lines: string[] = [];
    const copy = new GitlabSettingsCopy(memoryFile(null), (l) => lines.push(l), "C:\\x\\copy.json");
    expect(await copy.recall()).toBeNull();
    expect(lines).toEqual(["gitlab settings copy missing: C:\\x\\copy.json"]);
  });

  it("logs a failed read or write with fixed words and never throws", async () => {
    const lines: string[] = [];
    const copy = new GitlabSettingsCopy(
      {
        load: async () => {
          throw new Error("EACCES C:\\secret");
        },
        save: async () => {
          throw new Error("EACCES C:\\secret");
        },
      },
      (l) => lines.push(l),
    );
    expect(await copy.recall()).toBeNull();
    await copy.remember(SET);
    expect(lines).toEqual(["gitlab settings copy not read", "gitlab settings copy not saved"]);
  });
});

describe("followGitlab with a copy", () => {
  it("keeps a copy of every GitLab setting Stream Deck delivers", async () => {
    const file = memoryFile();
    const f = follow({ initial: async () => ({ gitlab: SET }), file });
    await vi.waitFor(() => expect(f.applied).toEqual([SET]));
    await vi.waitFor(() => expect(JSON.parse(file.text ?? "null")).toEqual(SET));
    f.listeners[0]?.({ settings: { gitlab: { ...SET, projects: [7] } } });
    await vi.waitFor(() =>
      expect(JSON.parse(file.text ?? "null")).toMatchObject({ projects: [7] }),
    );
    expect(f.restored).toEqual([]);
    expect(f.lines).toEqual([
      "gitlab settings from Stream Deck: 2 projects",
      "gitlab settings from Stream Deck: 1 projects",
    ]);
  });

  it("restores the copy when Stream Deck has lost the GitLab settings", async () => {
    const file = memoryFile(JSON.stringify(SET));
    const f = follow({ initial: async () => ({ preferPinned: true }), file });
    await vi.waitFor(() => expect(f.applied).toEqual([SET]));
    await vi.waitFor(() => expect(f.restored).toEqual([SET]));
    expect(f.lines).toEqual([
      "gitlab settings missing in Stream Deck; copy: found",
      "gitlab settings missing in Stream Deck: restored from the copy",
    ]);
  });

  it("applies the default without a copy, and a copy that is only the default is not written back", async () => {
    for (const [text, copy, why] of [
      [null, "none", ["gitlab settings copy missing"]],
      [JSON.stringify({ ...DEFAULT, enabled: false }), "found", []],
      ["{", "none", ["gitlab settings copy not JSON (1 chars)"]],
    ] as const) {
      const f = follow({ initial: async () => ({}), file: memoryFile(text) });
      await vi.waitFor(() => expect(f.applied).toEqual([DEFAULT]));
      expect(f.restored).toEqual([]);
      expect(f.lines).toEqual([...why, `gitlab settings missing in Stream Deck; copy: ${copy}`]);
    }
  });

  it("uses the copy when the settings cannot be read, but does not write it back", async () => {
    const file = memoryFile(JSON.stringify(SET));
    const f = follow({
      initial: async () => {
        throw new Error("not connected");
      },
      file,
    });
    await vi.waitFor(() => expect(f.applied).toEqual([SET]));
    expect(f.restored).toEqual([]);
    expect(f.lines).toEqual([
      "global settings not read: Error",
      "gitlab settings not read from Stream Deck; copy: found",
    ]);
  });

  it("logs a failed restore and still applies the copy", async () => {
    const f = follow({
      initial: async () => ({}),
      file: memoryFile(JSON.stringify(SET)),
      restore: async () => {
        throw new Error("socket closed");
      },
    });
    await vi.waitFor(() => expect(f.applied).toEqual([SET]));
    await vi.waitFor(() => expect(f.lines).toContain("gitlab settings not restored"));
  });

  it("handles settings in the order they arrive", async () => {
    let release: () => void = () => {};
    let reading = false;
    const file = memoryFile(JSON.stringify(SET));
    file.load = () =>
      new Promise((r) => {
        reading = true;
        release = () => r(JSON.stringify(SET));
      });
    const f = follow({ initial: async () => ({}), file });
    // the copy is still being read for the first settings; a later event must not overtake them
    await vi.waitFor(() => expect(reading).toBe(true));
    f.listeners[0]?.({ settings: { gitlab: { ...SET, projects: [1] } } });
    await new Promise((r) => setTimeout(r, 10));
    expect(f.applied).toEqual([]);
    release();
    await vi.waitFor(() => expect(f.applied).toHaveLength(2));
    expect(f.applied).toEqual([SET, { ...SET, projects: [1] }]);
  });
});
