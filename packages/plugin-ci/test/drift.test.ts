import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatResult, skipped } from "@vibetribe/infra";
import type { GitlabClient, PipelineInfo } from "@vibetribe/pipelines";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { gitlabDrift, readGitlabSettings } from "../scripts/drift";
import type { RunPowerShell } from "../src/gitlab/token-store";
import type { GitlabTokens } from "../src/gitlab/tokens";

const SECRET = "glpat-fake-token";
const ORIGIN = "https://gitlab.example.com";
const PROJECT = "secret-project";

let dataDir = "";
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "vt-ci-drift-"));
});
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

const saveCopy = (value: unknown): void =>
  writeFileSync(join(dataDir, "gitlab-settings.json"), JSON.stringify(value));

const pipeline: PipelineInfo = {
  id: 11,
  projectId: 7,
  ref: `feature/${PROJECT}`,
  status: "failed",
  source: "push",
  webUrl: `${ORIGIN}/group/${PROJECT}/-/pipelines/11`,
  updatedAt: 0,
  finishedAt: 0,
  username: "h2k",
};

/** Records which project each request asks about. */
function client(asked: number[]): GitlabClient {
  return {
    user: async () => ({ kind: "ok", value: { username: "h2k", tokenExpiresAt: null } }),
    pipelines: async (projectId: number) => {
      asked.push(projectId);
      return { kind: "ok", value: [pipeline] };
    },
    firstFailedJobUrl: async (projectId: number) => {
      asked.push(projectId);
      return { kind: "ok", value: `${ORIGIN}/group/${PROJECT}/-/jobs/3` };
    },
  } as unknown as GitlabClient;
}

const storeOf = (loads: string[]): Pick<GitlabTokens, "load"> => ({
  load: async (origin) => {
    loads.push(origin);
    return SECRET;
  },
});

/** A fake DPAPI unprotect: base64 back to the plain text. */
const unprotect: RunPowerShell = async (_script, stdin) => ({
  code: 0,
  stdout: Buffer.from(stdin.trim(), "base64").toString(),
});

/** Writes a token file under `home` whose decrypted text is `plain`; returns its path. */
function tokenFile(home: string, plain: string): string {
  mkdirSync(join(home, ".vibetribe"));
  const path = join(home, ".vibetribe", "gitlab-token");
  writeFileSync(path, Buffer.from(plain).toString("base64"));
  return path;
}

describe("pnpm drift ci", () => {
  it.each([
    [
      "bound to another origin",
      JSON.stringify({ v: 1, origin: "https://other.example.com", token: SECRET }),
    ],
    ["malformed", "not json"],
  ])("drift keeps a token file that is %s and reports no usable token", async (_name, plain) => {
    saveCopy({ enabled: true, origin: ORIGIN, projects: [7] });
    const path = tokenFile(dataDir, plain);
    const before = readFileSync(path, "utf8");
    const r = await gitlabDrift({
      settings: readGitlabSettings(dataDir),
      platform: "windows",
      home: dataDir,
      run: unprotect,
      makeClient: () => {
        throw new Error("no client without a token");
      },
    });
    expect(r).toEqual([skipped("gitlab", "no usable token")]);
    expect(existsSync(path)).toBe(true);
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  it("drift reads address and projects from the settings copy", async () => {
    saveCopy({ enabled: true, origin: ORIGIN, projects: [7, 9] });
    const loads: string[] = [];
    const made: string[][] = [];
    const asked: number[] = [];
    const r = await gitlabDrift({
      settings: readGitlabSettings(dataDir),
      platform: "windows",
      home: "/h",
      store: storeOf(loads),
      makeClient: (origin, token) => {
        made.push([origin, token]);
        return client(asked);
      },
    });
    expect(loads).toEqual([ORIGIN]);
    expect(made).toEqual([[ORIGIN, SECRET]]);
    expect(asked).toEqual([7, 7]);
    expect(r.map((x) => x.outcome)).toEqual(["ok", "ok", "ok"]);
  });

  it("drift skips with settings not readable when the copy is missing", async () => {
    const loads: string[] = [];
    expect(readGitlabSettings(dataDir)).toBeNull();
    const r = await gitlabDrift({
      settings: readGitlabSettings(dataDir),
      platform: "windows",
      home: "/h",
      store: storeOf(loads),
    });
    expect(r).toEqual([skipped("gitlab", "settings not readable")]);
    expect(loads).toEqual([]);
  });

  it.each([
    ["not JSON", "{"],
    ["an array", "[]"],
  ])("drift treats a copy that is %s as not readable", (_name, text) => {
    writeFileSync(join(dataDir, "gitlab-settings.json"), text);
    expect(readGitlabSettings(dataDir)).toBeNull();
  });

  it("drift ignores enabled", async () => {
    saveCopy({ enabled: false, origin: ORIGIN, projects: [7] });
    const loads: string[] = [];
    const asked: number[] = [];
    const r = await gitlabDrift({
      settings: readGitlabSettings(dataDir),
      platform: "mac",
      home: "/h",
      store: storeOf(loads),
      makeClient: () => client(asked),
    });
    expect(loads).toEqual([ORIGIN]);
    expect(asked).toEqual([7, 7]);
    expect(r).not.toContainEqual(skipped("gitlab", "off"));
  });

  it.each([
    ["none", async () => null],
    ["unreadable", async () => Promise.reject(new Error("token unreadable"))],
  ])("drift skips without a usable token (%s)", async (_what, load) => {
    saveCopy({ enabled: true, origin: ORIGIN, projects: [7] });
    const r = await gitlabDrift({
      settings: readGitlabSettings(dataDir),
      platform: "windows",
      home: "/h",
      store: { load },
      makeClient: () => {
        throw new Error("no client without a token");
      },
    });
    expect(r).toEqual([skipped("gitlab", "no usable token")]);
  });

  it("drift output never contains token, origin or project names", async () => {
    saveCopy({ enabled: true, origin: ORIGIN, projects: [7] });
    const r = await gitlabDrift({
      settings: readGitlabSettings(dataDir),
      platform: "windows",
      home: "/h",
      store: storeOf([]),
      makeClient: () => client([]),
    });
    const text = `${JSON.stringify(r)}\n${r.map(formatResult).join("\n")}`;
    for (const s of [SECRET, "gitlab.example.com", PROJECT, "h2k"]) expect(text).not.toContain(s);
  });
});
