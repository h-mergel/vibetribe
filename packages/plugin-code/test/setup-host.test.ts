import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type HostSetupPlatform, hostSetup } from "../src/setup/host";

/** A temporary profile and a fake Stream Deck node: never the real one. */
function setup(
  source = "// reporter",
  platform: HostSetupPlatform = "win32",
  gitBash: () => string | null = () => null,
) {
  const home = mkdtempSync(join(tmpdir(), "vt-pi-home-"));
  const nodePath = join(mkdtempSync(join(tmpdir(), "vt-pi-node-")), "node.exe");
  writeFileSync(nodePath, "node");
  const lines: string[] = [];
  const s = hostSetup({
    platform,
    home,
    reporterSource: source,
    opencodeSource: "// opencode",
    nodePath,
    nodeVersion: "24.13.1",
    log: (l) => lines.push(l),
    gitBash,
    now: () => new Date(Date.UTC(2026, 9, 18)),
  });
  return { s, home, lines };
}

describe("hostSetup on Windows", () => {
  it("installs the hooks with a copy of the plugin's node and reads them back as installed", () => {
    const { s, home } = setup();
    expect(s.state()).toEqual({ claude: "missing", opencode: null });
    expect(s.install()).toEqual({ ok: true, text: "Set up on Windows." });
    expect(s.state()).toEqual({ claude: "installed", opencode: null });
    expect(readFileSync(join(home, ".vibetribe", "node-24.13.1.exe"), "utf8")).toBe("node");
    expect(readFileSync(join(home, ".vibetribe", "reporter.mjs"), "utf8")).toBe("// reporter");
  });

  it("removes the hooks again", () => {
    const { s, home } = setup();
    s.install();
    expect(s.uninstall()).toEqual({ ok: true, text: "Removed from Windows." });
    expect(s.state()).toEqual({ claude: "missing", opencode: null });
    const settings = JSON.parse(readFileSync(join(home, ".claude", "settings.json"), "utf8"));
    expect(settings).toEqual({});
  });

  it("reports a broken settings.json as text and changes nothing", () => {
    const { s, home, lines } = setup();
    mkdirSync(join(home, ".claude"));
    writeFileSync(join(home, ".claude", "settings.json"), "{ nope");
    const result = s.install();
    expect(result.ok).toBe(false);
    expect(result.text).toMatch(/settings\.json is not valid JSON .*nothing was changed\.$/);
    expect(readFileSync(join(home, ".claude", "settings.json"), "utf8")).toBe("{ nope");
    expect(lines.at(-1)).toMatch(/^setup failed: /);
  });

  it("reports an unexpected failure as text instead of throwing", () => {
    const { s, home } = setup();
    writeFileSync(join(home, ".vibetribe"), "a file where the folder belongs");
    const result = s.install();
    expect(result.ok).toBe(false);
    expect(result.text).toMatch(/^Setup failed: Error: (EEXIST|ENOTDIR)/);
  });
});

/** A settings.json with someone else's statusline, which setup keeps behind its own. */
function withStatusline(home: string): void {
  mkdirSync(join(home, ".claude"));
  writeFileSync(
    join(home, ".claude", "settings.json"),
    JSON.stringify({ statusLine: { type: "command", command: "my-statusline" } }),
  );
}

describe("hostSetup Git Bash lookup", () => {
  it("looks for Git Bash on Windows when a previous statusline is kept", () => {
    let asked = 0;
    const { s, home } = setup("// reporter", "win32", () => {
      asked++;
      return null;
    });
    withStatusline(home);
    expect(s.install().ok).toBe(true);
    expect(asked).toBe(1);
  });
});

describe("hostSetup on a Mac", () => {
  it("installs the hooks with an executable copy of the plugin's node", () => {
    const { s, home } = setup("// reporter", "darwin");
    expect(s.install()).toEqual({ ok: true, text: "Set up on this Mac." });
    expect(s.state()).toEqual({ claude: "installed", opencode: null });
    const copy = join(home, ".vibetribe", "node-24.13.1");
    expect(readFileSync(copy, "utf8")).toBe("node");
    expect(statSync(copy).mode & 0o777).toBe(0o755);
    const settings = readFileSync(join(home, ".claude", "settings.json"), "utf8");
    expect(settings).toContain(copy);
  });

  it("removes the hooks again", () => {
    const { s } = setup("// reporter", "darwin");
    s.install();
    expect(s.uninstall()).toEqual({
      ok: true,
      text: "Removed from this Mac.",
    });
    expect(s.state()).toEqual({ claude: "missing", opencode: null });
  });

  it("never looks for Git Bash, also with a previous statusline to keep", () => {
    let asked = 0;
    const { s, home } = setup("// reporter", "darwin", () => {
      asked++;
      return "/bin/bash";
    });
    withStatusline(home);
    expect(s.install().ok).toBe(true);
    expect(asked).toBe(0);
  });
});
