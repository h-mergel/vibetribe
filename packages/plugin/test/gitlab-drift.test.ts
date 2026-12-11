import { type GitlabClient, ok, skipped } from "@vibetribe/hub";
import { describe, expect, it } from "vitest";
import { gitlabDrift, readGitlabSettings } from "../scripts/gitlab-drift";
import type { GitlabTokens } from "../src/gitlab/tokens";

const SECRET = "glpat-fake-token";
const on = { enabled: true, origin: "https://gitlab.example.com", projects: [5] };

function client(calls: string[]): GitlabClient {
  return {
    user: async () => {
      calls.push("user");
      return { kind: "ok", value: { username: "h2k", tokenExpiresAt: null } };
    },
    pipelines: async () => {
      calls.push("pipelines");
      return { kind: "ok", value: [] };
    },
  } as unknown as GitlabClient;
}

describe("gitlabDrift", () => {
  it("does not guess when the settings cannot be read", async () => {
    expect(readGitlabSettings()).toBeNull();
    expect(await gitlabDrift({ settings: null, home: "/h" })).toEqual([
      skipped("gitlab", "settings not readable"),
    ]);
  });

  it("reads no token and asks nothing when GitLab is off", async () => {
    const loads: string[] = [];
    const store: Pick<GitlabTokens, "load"> = {
      load: async (origin: string) => {
        loads.push(origin);
        return SECRET;
      },
    };
    const r = await gitlabDrift({
      settings: { ...on, enabled: false },
      home: "/h",
      store,
      makeClient: () => {
        throw new Error("no client when off");
      },
    });
    expect(r).toEqual([skipped("gitlab", "off")]);
    expect(loads).toEqual([]);
  });

  it("skips without a usable token", async () => {
    const r = await gitlabDrift({ settings: on, home: "/h", store: { load: async () => null } });
    expect(r).toEqual([skipped("gitlab", "no usable token")]);
  });

  it("checks the first project with the stored token and prints none of it", async () => {
    const calls: string[] = [];
    const made: string[][] = [];
    const r = await gitlabDrift({
      settings: on,
      home: "/h",
      store: { load: async () => SECRET },
      makeClient: (origin, token) => {
        made.push([origin, token]);
        return client(calls);
      },
    });
    expect(made).toEqual([[on.origin, SECRET]]);
    expect(calls).toEqual(["user", "pipelines"]);
    expect(r[0]?.outcome).toBe("ok");
    expect(r[1]).toEqual(ok("gitlab pipelines", "entries: 0"));
    const text = JSON.stringify(r);
    for (const s of [SECRET, "gitlab.example.com", "h2k"]) expect(text).not.toContain(s);
  });
});
