import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CLAUDE_DESKTOP_BUNDLE_ID, createMacOpener } from "../src/jump/open-mac";

const URL_OK = "claude://claude.ai/epitaxy/local_11111111-2222-3333-4444-555555555555";

class FakeChild extends EventEmitter {
  kill = vi.fn();
}

function setup() {
  const child = new FakeChild();
  const spawn = vi.fn((_f: string, _a: string[], _o: object) => child);
  const lines: string[] = [];
  const opener = createMacOpener((l) => lines.push(l), spawn);
  return { child, spawn, lines, opener };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createMacOpener", () => {
  it("refuses a link that is not a claude link without spawning", async () => {
    const { spawn, lines, opener } = setup();
    expect(await opener.open("https://example.com/x")).toBe("failed");
    expect(spawn).not.toHaveBeenCalled();
    expect(lines).toEqual(['jump refused: "https://example.com/x" is not a claude link']);
  });

  it("runs /usr/bin/open for Claude Desktop without a shell and opens on exit 0", async () => {
    const { child, spawn, opener } = setup();
    const p = opener.open(URL_OK);
    expect(spawn).toHaveBeenCalledWith("/usr/bin/open", ["-b", CLAUDE_DESKTOP_BUNDLE_ID, URL_OK], {
      stdio: "ignore",
      shell: false,
    });
    child.emit("exit", 0);
    expect(await p).toBe("opened");
  });

  it("opens an opencode link without naming an app", async () => {
    const { child, spawn, opener } = setup();
    const p = opener.open("opencode://session/ses_1");
    expect(spawn.mock.calls[0]?.[1]).toEqual(["opencode://session/ses_1"]);
    child.emit("exit", 0);
    expect(await p).toBe("opened");
  });

  it("fails with one log line on a non-zero exit", async () => {
    const { child, lines, opener } = setup();
    const p = opener.open(URL_OK);
    child.emit("exit", 1);
    expect(await p).toBe("failed");
    expect(lines).toEqual(["jump failed: exit 1"]);
  });

  it("fails on a spawn error", async () => {
    const { child, lines, opener } = setup();
    const p = opener.open(URL_OK);
    child.emit("error", new Error("ENOENT"));
    expect(await p).toBe("failed");
    expect(lines).toHaveLength(1);
  });

  it("kills open and fails when it does not exit within 10 s", async () => {
    vi.useFakeTimers();
    const { child, opener } = setup();
    const p = opener.open(URL_OK);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(child.kill).toHaveBeenCalled();
    expect(await p).toBe("failed");
  });

  it("logs a timed-out open once, also when the killed process exits or errors later", async () => {
    vi.useFakeTimers();
    const { child, lines, opener } = setup();
    const p = opener.open(URL_OK);
    await vi.advanceTimersByTimeAsync(10_000);
    child.emit("exit", null);
    child.emit("error", new Error("EPIPE"));
    expect(await p).toBe("failed");
    expect(lines).toEqual(["jump failed: open did not exit within 10 s"]);
  });
});
