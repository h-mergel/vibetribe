import { describe, expect, it, vi } from "vitest";
import {
  type ProcessOutcome,
  reasonOf,
  WSL_SETUP_SCRIPT,
  type WslFiles,
  wslHookState,
  wslSetup,
  wslSetupArgs,
  wslSetupResult,
} from "../src/setup/wsl";

const REPORTER = "C:\\Users\\Jane Doe\\.vibetribe\\reporter.mjs";

describe("wslHookState", () => {
  const SOURCES = { reporter: "reporter source", opencode: "opencode source" };
  const SETTINGS = "\\\\wsl.localhost\\Ubuntu\\root\\.claude\\settings.json";
  const COPY = "\\\\wsl.localhost\\Ubuntu\\root\\.vibetribe\\reporter.mjs";
  const PLUGIN = "\\\\wsl.localhost\\Ubuntu\\root\\.config\\opencode\\plugins\\vibetribe.js";
  const CONFIG_DIR = "\\\\wsl.localhost\\Ubuntu\\root\\.config\\opencode";
  const SHARE_DIR = "\\\\wsl.localhost\\Ubuntu\\root\\.local\\share\\opencode";
  const failure = (code: string) => Object.assign(new Error(code), { code });
  const gone = async (): Promise<never> => {
    throw failure("ENOENT");
  };
  const share = (files: Record<string, string>, dirs: string[] = []): WslFiles => ({
    read: async (path) => files[path] ?? gone(),
    stat: async (path) => (dirs.includes(path) ? {} : gone()),
  });
  const judgeAs = (state: "installed") => () => state;

  it("is unknown without a home, which also means the distro is stopped", async () => {
    const read = vi.fn(async () => "");
    const files = { read, stat: vi.fn(async () => ({})) };
    expect(await wslHookState("Ubuntu", async () => null, SOURCES, files)).toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(files.stat).not.toHaveBeenCalled();
  });

  it("judges both hook files under the home as Windows reaches it, with every node counted as present", async () => {
    const judged: unknown[] = [];
    const state = await wslHookState(
      "Ubuntu",
      async () => "/root",
      SOURCES,
      share({ [SETTINGS]: "settings text", [COPY]: "copy text" }),
      (settings, copy, source, exists) => {
        judged.push(settings, copy, source, exists("/any/symlinked/node"));
        return "outdated";
      },
    );
    expect(state).toEqual({ claude: "outdated", opencode: null });
    expect(judged).toEqual(["settings text", "copy text", SOURCES.reporter, true]);
  });

  it("files that do not exist mean not set up, and opencode not found", async () => {
    expect(await wslHookState("Ubuntu", async () => "/root", SOURCES, share({}))).toEqual({
      claude: "missing",
      opencode: null,
    });
  });

  it.each([
    [{}, "missing"],
    [{ [PLUGIN]: "older" }, "outdated"],
    [{ [PLUGIN]: SOURCES.opencode }, "installed"],
  ] as const)("judges opencode's plugin where opencode ran: %o is %s", async (files, opencode) => {
    const state = await wslHookState(
      "Ubuntu",
      async () => "/root",
      SOURCES,
      share(files, [SHARE_DIR]),
      judgeAs("installed"),
    );
    expect(state).toEqual({ claude: "installed", opencode });
  });

  it.each(["settings", "copy"])(
    "any other failure reading the %s is unknown, not missing",
    async (which) => {
      const failing = { settings: SETTINGS, copy: COPY }[which];
      const files: WslFiles = {
        read: async (path) => {
          if (path === failing) throw failure("EACCES");
          return "{}";
        },
        stat: gone,
      };
      expect(await wslHookState("Ubuntu", async () => "/root", SOURCES, files)).toBeNull();
    },
  );

  it("an opencode plugin or folder that cannot be read leaves Claude Code's state readable", async () => {
    const unreadable: WslFiles = {
      read: async (path) => (path === PLUGIN ? Promise.reject(failure("EACCES")) : "{}"),
      stat: async () => ({}),
    };
    const unstattable: WslFiles = {
      read: gone,
      stat: async () => {
        throw failure("ELOOP");
      },
    };
    for (const files of [unreadable, unstattable])
      expect(
        await wslHookState("Ubuntu", async () => "/root", SOURCES, files, judgeAs("installed")),
      ).toEqual({ claude: "installed", opencode: null });
  });

  it("finds opencode through its config folder too", async () => {
    const state = await wslHookState(
      "Ubuntu",
      async () => "/root",
      SOURCES,
      share({}, [CONFIG_DIR]),
      judgeAs("installed"),
    );
    expect(state).toEqual({ claude: "installed", opencode: "missing" });
  });

  it("looks for opencode only once Claude Code's files are read, so a stalled share holds at most two reads", async () => {
    const order: string[] = [];
    let release = () => {};
    const stalled = new Promise<void>((r) => {
      release = r;
    });
    const files: WslFiles = {
      read: async (path) => {
        order.push(path);
        if (path === SETTINGS || path === COPY) await stalled;
        return gone();
      },
      stat: async (path) => {
        order.push(path);
        return gone();
      },
    };
    const probe = wslHookState("Ubuntu", async () => "/root", SOURCES, files);
    await new Promise((r) => setImmediate(r));
    expect([...order].sort()).toEqual([COPY, SETTINGS].sort());
    release();
    await probe;
    expect(order).toContain(PLUGIN);
  });
});

describe("wslSetupArgs", () => {
  it("runs as the configured user, so setup and the shown state talk about the same home", () => {
    expect(wslSetupArgs("Debian", REPORTER, "install", "forced").slice(0, 6)).toEqual([
      "-d",
      "Debian",
      "-u",
      "forced",
      "--cd",
      "~",
    ]);
  });

  it("runs the script in the home of the given distribution with the reporter path in forward slashes", () => {
    expect(wslSetupArgs("Debian", REPORTER, "install")).toEqual([
      "-d",
      "Debian",
      "--cd",
      "~",
      "-e",
      "sh",
      "-lc",
      WSL_SETUP_SCRIPT,
      "sh",
      "C:/Users/Jane Doe/.vibetribe/reporter.mjs",
      "install",
    ]);
  });

  it("the script needs node 20 or later, removes on 'remove' and passes the Windows home of the reporter otherwise", () => {
    expect(WSL_SETUP_SCRIPT).toContain('r=$(wslpath -u "$1") || exit 3;');
    expect(WSL_SETUP_SCRIPT).toContain("command -v node >/dev/null 2>&1 || exit 127;");
    expect(WSL_SETUP_SCRIPT).toContain(
      'node -e "process.exit(parseInt(process.versions.node) < 20 ? 1 : 0)" || exit 4;',
    );
    expect(WSL_SETUP_SCRIPT).toContain(
      'if [ "$2" = remove ]; then exec node "$r" setup --uninstall; fi;',
    );
    expect(WSL_SETUP_SCRIPT).toContain(
      'exec node "$r" setup --windows-home "$(dirname "$(dirname "$r")")"',
    );
  });
});

describe("wslSetupResult", () => {
  const result = (code: number | null, stderr = "") =>
    wslSetupResult("Debian", "install", { code, stderr });

  it("names the distribution on success, for both modes", () => {
    expect(result(0)).toEqual({ ok: true, text: "Set up in WSL (Debian)." });
    expect(wslSetupResult("Debian", "remove", { code: 0, stderr: "" })).toEqual({
      ok: true,
      text: "Removed from WSL (Debian).",
    });
  });

  it("explains a node off the login PATH, a node too old, an unreachable reporter and a wsl.exe that did not answer", () => {
    expect(result(127).text).toBe(
      "Node.js is not on the login PATH in WSL (Debian) (~/.profile; nvm or fnm set up only in ~/.bashrc does not count). Install Node.js 20 or later there, then try again.",
    );
    expect(result(4).text).toBe(
      "Node.js in WSL (Debian) is older than 20. Install Node.js 20 or later there, then try again.",
    );
    expect(result(3).text).toBe(
      "WSL (Debian) cannot reach the Windows files. Set up Windows first.",
    );
    expect(result(null).text).toBe("wsl.exe did not answer. Is WSL (Debian) working?");
    for (const code of [127, 4, 3, null]) expect(result(code).ok).toBe(false);
  });

  it("shows the reporter's own error line, else the exit code; wsl.exe's own codes get a plain message", () => {
    expect(result(1, "\n/home/h2k/.claude/settings.json is not valid JSON.\n\n")).toEqual({
      ok: false,
      text: "/home/h2k/.claude/settings.json is not valid JSON.",
    });
    expect(result(1, " \n")).toEqual({ ok: false, text: "Setup in WSL (Debian) failed (exit 1)." });
    expect(result(4294967295).text).toBe(
      "wsl.exe could not run the setup in WSL (Debian) (exit 4294967295).",
    );
  });
});

describe("reasonOf", () => {
  it("skips the stack trace and Node's version footer", () => {
    const crash =
      "file:///home/h2k/.vibetribe/reporter.mjs:12\nSyntaxError: Unexpected token '?'\n    at ModuleLoader.moduleStrategy (node:internal/modules/esm/translators:146:18)\n    at callTranslator (node:internal/modules/esm/loader:310:14)\n\nNode.js v12.22.9\n";
    expect(reasonOf(crash)).toBe("SyntaxError: Unexpected token '?'");
  });

  it("drops NUL characters from the error output", () => {
    const utf16 = Buffer.from("There is no distribution with the supplied name.\r\n", "utf16le");
    expect(reasonOf(utf16.toString("utf8"))).toBe(
      "There is no distribution with the supplied name.",
    );
    expect(reasonOf(" \n")).toBeNull();
  });
});

describe("wslSetup", () => {
  it("runs wsl.exe once and maps its outcome", async () => {
    const calls: [string, string[]][] = [];
    const run = async (file: string, args: string[]): Promise<ProcessOutcome> => {
      calls.push([file, args]);
      return { code: 0, stderr: "" };
    };
    expect(await wslSetup("Debian", REPORTER, "remove", run)).toEqual({
      ok: true,
      text: "Removed from WSL (Debian).",
    });
    expect(calls).toEqual([["wsl.exe", wslSetupArgs("Debian", REPORTER, "remove")]]);
  });
});
