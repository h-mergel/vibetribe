import { Hub, SETUP_SOURCE } from "@vibetribe/hub";
import type { SetupState, ToolStates } from "@vibetribe/reporter/setup";
import { describe, expect, it } from "vitest";
import { requestOf, SetupController, type SetupView } from "../src/setup/controller";
import type { SetupResult } from "../src/setup/host";
import type { WslMode } from "../src/setup/wsl";

/** Lets the background lookup of WSL finish. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Claude Code in that state, opencode not found. */
const claudeOnly = (claude: SetupState): ToolStates => ({ claude, opencode: null });

/**
 * `distros`: what each lookup of WSL answers, in turn (the last one repeats). A bare state stands
 * for Claude Code alone.
 */
function controller(
  o: {
    state?: SetupState;
    opencode?: SetupState | null;
    distros?: (string | null)[];
    wslState?: () => Promise<SetupState | ToolStates | null>;
  } = {},
) {
  let state: SetupState = o.state ?? "missing";
  let unreadable = false;
  const distros = o.distros ?? ["Debian"];
  let lookups = 0;
  const views: SetupView[] = [];
  const calls: string[] = [];
  const found: string[] = [];
  const logs: string[] = [];
  const hub = new Hub();
  let releaseWsl: (r: SetupResult) => void = () => {};
  const c = new SetupController({
    host: {
      state: () => {
        if (unreadable) throw new Error("EACCES");
        return { claude: state, opencode: o.opencode ?? null };
      },
      install: () => {
        calls.push("install");
        state = "installed";
        return { ok: true, text: "installed" };
      },
      uninstall: () => {
        calls.push("uninstall");
        state = "missing";
        return { ok: true, text: "removed" };
      },
    },
    findDistro: async () => distros[Math.min(lookups++, distros.length - 1)] ?? null,
    wslFound: (distro) => found.push(distro),
    wslState: async () => {
      const answer = o.wslState ? await o.wslState() : null;
      return typeof answer === "string" ? claudeOnly(answer) : answer;
    },
    wsl: (distro: string, mode: WslMode) => {
      calls.push(`wsl ${distro} ${mode}`);
      return new Promise((resolve) => {
        releaseWsl = resolve;
      });
    },
    publish: (v) => views.push(v),
    hub,
    now: () => 5,
    log: (line) => logs.push(line),
  });
  return {
    c,
    logs,
    views,
    calls,
    found,
    hub,
    lookups: () => lookups,
    release: (r: SetupResult) => releaseWsl(r),
    breakState: () => {
      unreadable = true;
    },
  };
}

describe("requestOf", () => {
  it("knows exactly the five requests of the property inspector", () => {
    for (const r of ["refresh", "install", "remove", "install-wsl", "remove-wsl"])
      expect(requestOf({ setup: r })).toBe(r);
    expect(requestOf({ setup: "rm -rf" })).toBeNull();
    expect(requestOf("install")).toBeNull();
    expect(requestOf(null)).toBeNull();
  });
});

describe("SetupController", () => {
  it("marks missing hooks on the hub and shows the state, then the WSL distribution once found", async () => {
    const { c, views, hub, found } = controller();
    c.refresh();
    expect(hub.state(5).sources[SETUP_SOURCE]?.error).toBe("Claude Code hooks not set up");
    expect(views.at(-1)).toEqual({
      host: "missing",
      hostTools: claudeOnly("missing"),
      wsl: null,
      wslState: null,
      wslTools: null,
      busy: false,
      message: null,
    });
    await settle();
    expect(views.at(-1)).toEqual({
      host: "missing",
      hostTools: claudeOnly("missing"),
      wsl: "Debian",
      wslState: null,
      wslTools: null,
      busy: false,
      message: null,
    });
    expect(found).toEqual(["Debian"]);
  });

  it("looks for WSL again on the next refresh until it is found, and then never again", async () => {
    const { c, views, found, lookups } = controller({ distros: [null, "Debian"] });
    c.refresh();
    await settle();
    expect(views.at(-1)?.wsl).toBeNull();
    c.refresh();
    c.refresh();
    await settle();
    expect(views.at(-1)?.wsl).toBe("Debian");
    c.refresh();
    await settle();
    expect(found).toEqual(["Debian"]);
    expect(lookups()).toBe(2);
  });

  it("shows the WSL state once WSL is found and on every later refresh", async () => {
    let wslState: SetupState | null = "missing";
    const { c, views } = controller({ wslState: async () => wslState });
    c.refresh();
    await settle();
    expect(views.at(-1)?.wslState).toBe("missing");
    wslState = "installed";
    c.refresh();
    await settle();
    expect(views.at(-1)?.wslState).toBe("installed");
    wslState = null;
    c.refresh();
    await settle();
    expect(views.at(-1)?.wslState).toBeNull();
  });

  it("never reads a WSL state before WSL is found", async () => {
    let reads = 0;
    const { c } = controller({
      distros: [null],
      wslState: async () => {
        reads++;
        return "installed";
      },
    });
    c.refresh();
    await settle();
    expect(reads).toBe(0);
  });

  it("a failed read of the WSL state drops the old state and is logged", async () => {
    let fail = false;
    const { c, views, logs } = controller({
      wslState: async () => {
        if (fail) throw new Error("EIO");
        return "installed";
      },
    });
    c.refresh();
    await settle();
    expect(views.at(-1)?.wslState).toBe("installed");
    fail = true;
    c.refresh();
    await settle();
    expect(views.at(-1)?.wslState).toBeNull();
    expect(logs.join()).toContain("EIO");
  });

  it("an answer that arrives after a newer refresh does not overwrite it", async () => {
    const answers: ((s: SetupState | null) => void)[] = [];
    const { c, views } = controller({
      wslState: () => new Promise((resolve) => answers.push(resolve)),
    });
    c.refresh();
    await settle();
    c.refresh();
    expect(answers).toHaveLength(2);
    answers[1]?.("installed");
    await settle();
    answers[0]?.("missing");
    await settle();
    expect(views.at(-1)?.wslState).toBe("installed");
  });

  it("calls outdated hooks an update and clears the mark once installed", async () => {
    const { c, hub } = controller({ state: "outdated" });
    c.refresh();
    expect(hub.state(5).sources[SETUP_SOURCE]?.error).toBe("Setup needs an update");
    await c.handle({ setup: "install" });
    expect(hub.state(5).sources[SETUP_SOURCE]).toEqual({ health: "ok", lastAt: 5, error: null });
  });

  it("marks outdated hooks in WSL until they are updated there", async () => {
    let wslState: SetupState = "outdated";
    const { c, hub, release } = controller({ state: "installed", wslState: async () => wslState });
    const error = () => hub.state(5).sources[SETUP_SOURCE]?.error;
    c.refresh();
    expect(error()).toBeNull();
    await settle();
    expect(error()).toBe("Setup in WSL needs an update");
    c.refresh();
    expect(error()).toBe("Setup in WSL needs an update");
    const running = c.handle({ setup: "install-wsl" });
    await settle();
    wslState = "installed";
    release({ ok: true, text: "in WSL" });
    await running;
    await settle();
    expect(error()).toBeNull();
  });

  it.each(["missing", "installed", null] as const)(
    "does not mark hooks in WSL that are %s: setting them up there is optional",
    async (wslState) => {
      const { c, hub } = controller({ state: "installed", wslState: async () => wslState });
      c.refresh();
      await settle();
      expect(hub.state(5).sources[SETUP_SOURCE]?.error).toBeNull();
    },
  );

  it("names the hooks on Windows first", async () => {
    const { c, hub } = controller({ state: "outdated", wslState: async () => "outdated" });
    c.refresh();
    await settle();
    expect(hub.state(5).sources[SETUP_SOURCE]?.error).toBe("Setup needs an update");
  });

  it("asks again for a WSL state it does not know yet, and only for that", async () => {
    let wslState: SetupState | null = null;
    let reads = 0;
    const { c, hub } = controller({
      state: "installed",
      wslState: async () => {
        reads++;
        return wslState;
      },
    });
    c.retryWslState();
    await settle();
    expect(reads).toBe(0);
    c.refresh();
    await settle();
    wslState = "outdated";
    c.retryWslState();
    await settle();
    expect(reads).toBe(2);
    expect(hub.state(5).sources[SETUP_SOURCE]?.error).toBe("Setup in WSL needs an update");
    c.retryWslState();
    await settle();
    expect(reads).toBe(2);
  });

  it("installs and removes on Windows, showing each result", async () => {
    const { c, views, calls } = controller();
    c.refresh();
    await settle();
    await c.handle({ setup: "install" });
    expect(views.at(-1)).toEqual({
      host: "installed",
      hostTools: claudeOnly("installed"),
      wsl: "Debian",
      wslState: null,
      wslTools: null,
      busy: false,
      message: { ok: true, text: "installed" },
    });
    await c.handle({ setup: "remove" });
    expect(calls).toEqual(["install", "uninstall"]);
    expect(views.at(-1)?.host).toBe("missing");
  });

  it("sets up WSL only after Windows, and ignores clicks while a step runs", async () => {
    const { c, views, calls, release } = controller();
    c.refresh();
    await settle();
    await c.handle({ setup: "install-wsl" });
    expect(views.at(-1)?.message).toEqual({ ok: false, text: "Set up Windows first." });
    expect(calls).toEqual([]);
    await c.handle({ setup: "install" });
    const running = c.handle({ setup: "install-wsl" });
    expect(views.at(-1)?.busy).toBe(true);
    await c.handle({ setup: "remove" });
    await settle();
    release({ ok: true, text: "in WSL" });
    await running;
    expect(calls).toEqual(["install", "wsl Debian install"]);
    expect(views.at(-1)).toMatchObject({ busy: false, message: { ok: true, text: "in WSL" } });
  });

  it("offers no WSL step without a distribution", async () => {
    const { c, views, calls } = controller({ state: "installed", distros: [null] });
    c.refresh();
    await settle();
    await c.handle({ setup: "remove-wsl" });
    expect(calls).toEqual([]);
    expect(views.at(-1)).toMatchObject({
      wsl: null,
      message: { ok: false, text: "WSL was not found." },
    });
  });

  it("refresh clears the last message", async () => {
    const { c, views } = controller();
    await c.handle({ setup: "install" });
    await c.handle({ setup: "refresh" });
    expect(views.at(-1)?.message).toBeNull();
  });

  it("counts a state that cannot be read as missing", () => {
    const { c, views, hub, breakState } = controller({ state: "installed" });
    c.refresh();
    expect(views.at(-1)?.host).toBe("installed");
    breakState();
    c.refresh();
    expect(views.at(-1)?.host).toBe("missing");
    expect(hub.state(5).sources[SETUP_SOURCE]?.error).toBe("Claude Code hooks not set up");
  });
});

describe("SetupController per tool", () => {
  it("shows opencode apart from Claude Code and counts a lagging plugin as an update", () => {
    const { c, views, hub } = controller({ state: "installed", opencode: "outdated" });
    c.refresh();
    expect(views.at(-1)?.host).toBe("outdated");
    expect(views.at(-1)?.hostTools).toEqual({ claude: "installed", opencode: "outdated" });
    expect(hub.state(5).sources[SETUP_SOURCE]?.error).toBe("Setup needs an update");
  });

  it("shows opencode in WSL and asks for an update there when its plugin lags", async () => {
    const tools: ToolStates = { claude: "installed", opencode: "missing" };
    const { c, views, hub } = controller({ state: "installed", wslState: async () => tools });
    c.refresh();
    await settle();
    await settle();
    expect(views.at(-1)?.wslTools).toEqual(tools);
    expect(views.at(-1)?.wslState).toBe("outdated");
    expect(hub.state(5).sources[SETUP_SOURCE]?.error).toBe("Setup in WSL needs an update");
  });

  it("publishes WSL again when only opencode's state there changes, not for the same answer", async () => {
    let tools: ToolStates = { claude: "installed", opencode: null };
    const { c, views } = controller({ state: "installed", wslState: async () => tools });
    c.refresh();
    await settle();
    await settle();
    const before = views.length;
    tools = { claude: "installed", opencode: "installed" };
    c.refresh();
    await settle();
    expect(views.length).toBe(before + 2);
    expect(views.at(-1)?.wslTools).toEqual(tools);
    tools = { claude: "installed", opencode: "installed" };
    c.refresh();
    await settle();
    expect(views.length).toBe(before + 3);
  });
});
