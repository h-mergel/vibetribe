import { describe, expect, it } from "vitest";
import { changed, ok, skipped } from "../src/doctor/check";
import { checkGitlab } from "../src/doctor/gitlab";
import type { GitlabClient } from "../src/gitlab/api";
import type { GitlabResult, PipelineInfo } from "../src/gitlab/types";
import { INVALID_RESPONSE, UNEXPECTED_RESPONSE } from "../src/oauth";

const pipeline: PipelineInfo = {
  id: 77,
  projectId: 5,
  ref: "secret-branch",
  status: "failed",
  source: "push",
  webUrl: "https://gitlab.example.com/group/app/-/pipelines/77",
  updatedAt: 1,
  finishedAt: null,
  username: "h2k",
};

function fake(over: Partial<Record<keyof GitlabClient, GitlabResult<unknown>>> = {}): {
  client: GitlabClient;
  calls: string[];
} {
  const calls: string[] = [];
  const reply = (name: keyof GitlabClient, fallback: GitlabResult<unknown>) => {
    calls.push(name);
    return Promise.resolve(over[name] ?? fallback);
  };
  const client = {
    user: () => reply("user", { kind: "ok", value: { username: "h2k", tokenExpiresAt: null } }),
    pipelines: () => reply("pipelines", { kind: "ok", value: [pipeline] }),
    firstFailedJobUrl: () =>
      reply("firstFailedJobUrl", {
        kind: "ok",
        value: "https://gitlab.example.com/group/app/-/jobs/9",
      }),
  } as unknown as GitlabClient;
  return { client, calls };
}

describe("checkGitlab", () => {
  it("is skipped when GitLab is off, without a request", async () => {
    expect(await checkGitlab({ client: null, projectId: 5 })).toEqual([skipped("gitlab", "off")]);
  });

  it("checks the user, the pipelines list and the jobs list of the project", async () => {
    const { client, calls } = fake();
    const results = await checkGitlab({ client, projectId: 5 });
    expect(results.map((r) => r.outcome)).toEqual(["ok", "ok", "ok"]);
    expect(calls).toEqual(["user", "pipelines", "firstFailedJobUrl"]);
  });

  it("skips the project checks without a project", async () => {
    const { client, calls } = fake();
    const results = await checkGitlab({ client, projectId: null });
    expect(results[0]?.outcome).toBe("ok");
    expect(results.slice(1).every((r) => r.outcome === "skipped")).toBe(true);
    expect(calls).toEqual(["user"]);
  });

  it("changed on an unexpected shape, for each of the three requests", async () => {
    for (const message of [UNEXPECTED_RESPONSE, INVALID_RESPONSE]) {
      const bad: GitlabResult<unknown> = { kind: "error", message };
      expect((await checkGitlab({ client: fake({ user: bad }).client, projectId: 5 }))[0]).toEqual(
        changed("gitlab user", `${message}: the reply no longer has the expected shape`),
      );
      const pipes = await checkGitlab({ client: fake({ pipelines: bad }).client, projectId: 5 });
      expect(pipes[1]?.outcome).toBe("changed");
      const jobs = await checkGitlab({
        client: fake({ firstFailedJobUrl: bad }).client,
        projectId: 5,
      });
      expect(jobs[2]?.outcome).toBe("changed");
    }
  });

  it("skips on 401 and 429, and on other failures", async () => {
    const r = await checkGitlab({
      client: fake({ user: { kind: "unauthorized" } }).client,
      projectId: 5,
    });
    expect(r[0]).toEqual(skipped("gitlab user", "login rejected (401)"));
    const limited = await checkGitlab({
      client: fake({ pipelines: { kind: "rate_limited", retryAfterMs: null } }).client,
      projectId: 5,
    });
    expect(limited[1]).toEqual(skipped("gitlab pipelines", "rate limited (429)"));
    const down = await checkGitlab({
      client: fake({ pipelines: { kind: "error", message: "HTTP 502" } }).client,
      projectId: 5,
    });
    expect(down[1]).toEqual(skipped("gitlab pipelines", "HTTP 502"));
  });

  it("skips the jobs check when the project has no pipeline", async () => {
    const { client, calls } = fake({ pipelines: { kind: "ok", value: [] } });
    const results = await checkGitlab({ client, projectId: 5 });
    expect(results[1]).toEqual(ok("gitlab pipelines", "entries: 0"));
    expect(results[2]).toEqual(skipped("gitlab jobs", "no pipeline to ask about"));
    expect(calls).not.toContain("firstFailedJobUrl");
  });

  it("shows no names, urls or ids in any detail", async () => {
    const results = await checkGitlab({ client: fake().client, projectId: 5 });
    const text = JSON.stringify(results);
    for (const secret of ["h2k", "secret-branch", "gitlab.example.com", "group/app", "77"]) {
      expect(text).not.toContain(secret);
    }
  });
});
