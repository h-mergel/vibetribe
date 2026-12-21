import { afterEach, describe, expect, it, vi } from "vitest";

const run = vi.hoisted(() => ({ execFile: vi.fn(), spawn: vi.fn() }));
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  execFile: run.execFile,
  spawn: run.spawn,
}));

import { KeychainTokenStore } from "../src/gitlab/keychain-store";
import { GitlabTokenStore } from "../src/gitlab/token-store";
import { gitlabTokensFor } from "../src/platform";

afterEach(() => {
  run.execFile.mockClear();
  run.spawn.mockClear();
});

describe("gitlabTokensFor", () => {
  it("on a Mac: the login keychain, built without running anything", () => {
    expect(gitlabTokensFor("mac", "/nowhere", () => {})).toBeInstanceOf(KeychainTokenStore);
    expect(run.execFile).not.toHaveBeenCalled();
    expect(run.spawn).not.toHaveBeenCalled();
  });

  it("on Windows: the DPAPI file, built without running anything", () => {
    expect(gitlabTokensFor("windows", "/nowhere", () => {})).toBeInstanceOf(GitlabTokenStore);
    expect(run.execFile).not.toHaveBeenCalled();
    expect(run.spawn).not.toHaveBeenCalled();
  });
});
