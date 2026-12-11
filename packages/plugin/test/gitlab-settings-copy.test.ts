import { describe, expect, it, vi } from "vitest";
import {
  followGitlab,
  GITLAB_DEFAULT_ORIGIN,
  type GitlabSettings,
  GitlabSettingsCopy,
} from "../src/gitlab/settings";

const ORIGIN = "https://gl.example.com";
const ON: GitlabSettings = { enabled: true, origin: ORIGIN, projects: [7, 3] };
const OFF: GitlabSettings = {
  enabled: false,
  origin: GITLAB_DEFAULT_ORIGIN,
  projects: [],
};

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

describe("GitlabSettingsCopy", () => {
  it("saves only a change, and recalls what it saved", async () => {
    const file = memoryFile();
    const copy = new GitlabSettingsCopy(file, () => {});
    await copy.remember(ON);
    await copy.remember({ ...ON, projects: [7, 3] });
    expect(file.saves).toBe(1);
    expect(await new GitlabSettingsCopy(file, () => {}).recall()).toEqual(ON);
    await copy.remember(OFF);
    expect(file.saves).toBe(2);
    expect(await copy.recall()).toEqual(OFF);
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
    await copy.remember(ON);
    expect(lines).toEqual(["gitlab settings copy not read", "gitlab settings copy not saved"]);
  });
});

describe("followGitlab with a copy", () => {
  it("keeps a copy of every GitLab setting Stream Deck delivers", async () => {
    const file = memoryFile();
    const f = follow({ initial: async () => ({ gitlab: ON }), file });
    await vi.waitFor(() => expect(f.applied).toEqual([ON]));
    await vi.waitFor(() => expect(JSON.parse(file.text ?? "null")).toEqual(ON));
    f.listeners[0]?.({ settings: { gitlab: { ...ON, enabled: false } } });
    await vi.waitFor(() =>
      expect(JSON.parse(file.text ?? "null")).toMatchObject({ enabled: false }),
    );
    expect(f.restored).toEqual([]);
    expect(f.lines).toEqual([
      "gitlab settings from Stream Deck: on",
      "gitlab settings from Stream Deck: off",
    ]);
  });

  it("restores the copy when Stream Deck has lost the GitLab settings", async () => {
    const file = memoryFile(JSON.stringify(ON));
    const f = follow({ initial: async () => ({ preferPinned: true }), file });
    await vi.waitFor(() => expect(f.applied).toEqual([ON]));
    await vi.waitFor(() => expect(f.restored).toEqual([ON]));
    expect(f.lines).toEqual([
      "gitlab settings missing in Stream Deck; copy: on",
      "gitlab settings missing in Stream Deck: restored from the copy",
    ]);
  });

  it("applies the default without a copy, and a copy that is only the default is not written back", async () => {
    for (const [text, copy, why] of [
      [null, "none", ["gitlab settings copy missing"]],
      [JSON.stringify(OFF), "off", []],
      ["{", "none", ["gitlab settings copy not JSON (1 chars)"]],
    ] as const) {
      const f = follow({ initial: async () => ({}), file: memoryFile(text) });
      await vi.waitFor(() => expect(f.applied).toEqual([OFF]));
      expect(f.restored).toEqual([]);
      expect(f.lines).toEqual([...why, `gitlab settings missing in Stream Deck; copy: ${copy}`]);
    }
  });

  it("uses the copy when the settings cannot be read, but does not write it back", async () => {
    const file = memoryFile(JSON.stringify(ON));
    const f = follow({
      initial: async () => {
        throw new Error("not connected");
      },
      file,
    });
    await vi.waitFor(() => expect(f.applied).toEqual([ON]));
    expect(f.restored).toEqual([]);
    expect(f.lines).toEqual([
      "global settings not read: Error: not connected",
      "gitlab settings not read from Stream Deck; copy: on",
    ]);
  });

  it("logs a failed restore and still applies the copy", async () => {
    const f = follow({
      initial: async () => ({}),
      file: memoryFile(JSON.stringify(ON)),
      restore: async () => {
        throw new Error("socket closed");
      },
    });
    await vi.waitFor(() => expect(f.applied).toEqual([ON]));
    await vi.waitFor(() => expect(f.lines).toContain("gitlab settings not restored"));
  });

  it("handles settings in the order they arrive", async () => {
    let release: () => void = () => {};
    let reading = false;
    const file = memoryFile(JSON.stringify(ON));
    file.load = () =>
      new Promise((r) => {
        reading = true;
        release = () => r(JSON.stringify(ON));
      });
    const f = follow({ initial: async () => ({}), file });
    // the copy is still being read for the first settings; a later event must not overtake them
    await vi.waitFor(() => expect(reading).toBe(true));
    f.listeners[0]?.({ settings: { gitlab: { ...ON, projects: [1] } } });
    await new Promise((r) => setTimeout(r, 10));
    expect(f.applied).toEqual([]);
    release();
    await vi.waitFor(() => expect(f.applied).toHaveLength(2));
    expect(f.applied).toEqual([ON, { ...ON, projects: [1] }]);
  });
});
