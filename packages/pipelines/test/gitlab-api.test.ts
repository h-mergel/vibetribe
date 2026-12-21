import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GITLAB_TLS_ERROR } from "../src/domain/health";
import { createGitlabClient } from "../src/gitlab/api";

type Call = { url: string; init: RequestInit };

function fake(reply: (url: string) => Response | Promise<Response> | Error) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = await reply(url);
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof fetch;
  const client = createGitlabClient({ origin: "https://gl.example.com", token: "t", fetchImpl });
  return { calls, client };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

const readFixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`../fixtures/gitlab/${name}`, import.meta.url), "utf8"));
/** `GET /projects/:id/pipelines`: list items carry no `user` and no `finished_at`. */
const fixture = readFixture("pipelines.json");
/** `GET /projects/:id/pipelines/:id`: the single pipeline names its user and end. */
const single = readFixture("pipeline.json");

describe("createGitlabClient", () => {
  it("sends the token as Bearer, never as PRIVATE-TOKEN, with redirect error and a timeout", async () => {
    const { calls, client } = fake(() => json([]));
    await client.pipelines(7, { perPage: 5 });
    const init = calls[0]?.init as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer t");
    expect(Object.keys(headers).map((k) => k.toLowerCase())).not.toContain("private-token");
    expect(init.redirect).toBe("error");
    expect(init.signal).toBeDefined();
  });

  it("refuses redirects", async () => {
    const { client } = fake(() => new TypeError("redirect t"));
    const r = await client.pipeline(7, 1);
    expect(r).toEqual({ kind: "error", message: "network error" });
  });

  it("maps certificate failures to TLS error and other failures to network error", async () => {
    const failing = (code: string | undefined) =>
      fake(() => {
        const cause = Object.assign(new Error("x"), code === undefined ? {} : { code });
        return new TypeError("fetch failed", { cause });
      }).client.pipeline(7, 1);
    for (const code of [
      "SELF_SIGNED_CERT_IN_CHAIN",
      "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
      "DEPTH_ZERO_SELF_SIGNED_CERT",
      "CERT_HAS_EXPIRED",
      "ERR_TLS_CERT_ALTNAME_INVALID",
      "CERT_NOT_YET_VALID",
      "ERR_TLS_HANDSHAKE_TIMEOUT",
      // company CA not in Node's store: the most common case behind a proxy
      "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
      "UNABLE_TO_GET_ISSUER_CERT",
      "INVALID_CA",
      "HOSTNAME_MISMATCH",
    ]) {
      expect(await failing(code)).toEqual({ kind: "error", message: GITLAB_TLS_ERROR });
    }
    expect(GITLAB_TLS_ERROR).toBe("TLS error");
    for (const code of ["ECONNREFUSED", "ENOTFOUND", undefined]) {
      expect(await failing(code)).toEqual({ kind: "error", message: "network error" });
    }
  });

  it("rejects a non-https origin", () => {
    expect(() => createGitlabClient({ origin: "http://x", token: "t" })).toThrow();
    expect(() => createGitlabClient({ origin: "not a url", token: "t" })).toThrow();
  });

  it("maps pipeline statuses", async () => {
    const { client } = fake(() => json(fixture));
    const r = await client.pipelines(7, { perPage: 5 });
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.value.map((p) => [p.id, p.status])).toEqual([
      [104, "running"],
      [103, "canceled"],
      [102, "manual"],
      [101, "success"],
    ]);
    expect(r.value[0]).toEqual({
      id: 104,
      projectId: 7,
      ref: "main",
      status: "running",
      source: "push",
      webUrl: "https://gitlab.example.com/grp/app/-/pipelines/104",
      updatedAt: Date.parse("2026-12-05T10:01:00.000Z"),
      finishedAt: null,
      username: null,
    });
    expect(r.value.every((p) => p.username === null && p.finishedAt === null)).toBe(true);
  });

  it("reads user and finish time from a single pipeline", async () => {
    const { client } = fake(() => json(single));
    expect(await client.pipeline(7, 103)).toEqual({
      kind: "ok",
      value: {
        id: 103,
        projectId: 7,
        ref: "feat/a",
        status: "failed",
        source: "web",
        webUrl: "https://gitlab.example.com/grp/app/-/pipelines/103",
        updatedAt: Date.parse("2026-12-05T09:00:06.000Z"),
        finishedAt: Date.parse("2026-12-05T09:00:05.000Z"),
        username: "h2k",
      },
    });
  });

  it("maps an unknown status to running and skips a malformed list entry", async () => {
    const { client } = fake(() =>
      json([
        { ...fixture[0], status: "some_future_state" },
        { id: "not a number", status: "failed" },
        { ...fixture[1], status: "waiting_for_callback" },
        fixture[3],
      ]),
    );
    const r = await client.pipelines(7, { perPage: 5 });
    expect(r.kind === "ok" && r.value.map((p) => [p.id, p.status])).toEqual([
      [104, "running"],
      [103, "running"],
      [101, "success"],
    ]);
    // not a list at all still fails
    expect(await fake(() => json({ id: 1 })).client.pipelines(7, { perPage: 5 })).toEqual({
      kind: "error",
      message: "unexpected response",
    });
  });

  it.each(["created", "preparing", "waiting_for_resource", "scheduled"])(
    "maps %s to running",
    async (status) => {
      const { client } = fake(() => json({ ...single, status }));
      const r = await client.pipeline(7, 103);
      expect(r).toMatchObject({ kind: "ok", value: { status: "running" } });
    },
  );

  it("builds the pipelines query", async () => {
    const { calls, client } = fake(() => json([]));
    await client.pipelines(7, {
      ref: "feat/a",
      status: "success",
      source: "schedule",
      username: "h2k",
      updatedAfter: Date.parse("2026-12-04T10:00:00.000Z"),
      perPage: 5,
    });
    const u = new URL(calls[0]?.url as string);
    expect(u.origin + u.pathname).toBe("https://gl.example.com/api/v4/projects/7/pipelines");
    expect(Object.fromEntries(u.searchParams)).toEqual({
      ref: "feat/a",
      status: "success",
      source: "schedule",
      username: "h2k",
      updated_after: "2026-12-04T10:00:00.000Z",
      per_page: "5",
      order_by: "id",
      sort: "desc",
    });
  });

  it("encodes branch names and project paths", async () => {
    const { calls, client } = fake(() =>
      json({ id: 7, name: "App", path_with_namespace: "grp/app", default_branch: "main" }),
    );
    await client.branchExists(7, "feat/a b");
    expect(calls[0]?.url).toBe(
      "https://gl.example.com/api/v4/projects/7/repository/branches/feat%2Fa%20b",
    );
    const r = await client.project("grp/app");
    expect(calls[1]?.url).toBe("https://gl.example.com/api/v4/projects/grp%2Fapp");
    expect(r).toEqual({
      kind: "ok",
      value: { id: 7, name: "App", path: "grp/app", defaultBranch: "main" },
    });
  });

  it("maps branch and merge request existence", async () => {
    const gone = fake(() => json({}, 404));
    expect(await gone.client.branchExists(7, "x")).toEqual({ kind: "ok", value: false });
    expect(await gone.client.tagExists(7, "x")).toEqual({ kind: "ok", value: false });
    const tag = fake(() => json({ name: "api-1.2.3" }));
    expect(await tag.client.tagExists(7, "api-1.2.3")).toEqual({ kind: "ok", value: true });
    expect(tag.calls[0]?.url).toBe(
      "https://gl.example.com/api/v4/projects/7/repository/tags/api-1.2.3",
    );
    const open = fake(() => json({ state: "opened" }));
    expect(await open.client.mergeRequestOpen(7, 3)).toEqual({ kind: "ok", value: true });
    expect(open.calls[0]?.url).toBe("https://gl.example.com/api/v4/projects/7/merge_requests/3");
    const merged = fake(() => json({ state: "merged" }));
    expect(await merged.client.mergeRequestOpen(7, 3)).toEqual({ kind: "ok", value: false });
    const closed = fake(() => json({}, 404));
    expect(await closed.client.mergeRequestOpen(7, 3)).toEqual({ kind: "ok", value: false });
  });

  it("maps 401, 403, 404, 429 with Retry-After, 500 and a bad body", async () => {
    const status = async (s: number, headers: Record<string, string> = {}) =>
      fake(() => json({}, s, headers)).client.pipeline(7, 1);
    expect(await status(401)).toEqual({ kind: "unauthorized" });
    expect(await status(403)).toEqual({ kind: "unauthorized" });
    expect(await status(404)).toEqual({ kind: "not_found" });
    expect(await status(429, { "retry-after": "12" })).toEqual({
      kind: "rate_limited",
      retryAfterMs: 12_000,
    });
    expect(await status(429)).toEqual({ kind: "rate_limited", retryAfterMs: null });
    expect(await status(500)).toEqual({ kind: "error", message: "HTTP 500" });
    expect(await fake(() => json({ nope: 1 })).client.pipeline(7, 1)).toEqual({
      kind: "error",
      message: "unexpected response",
    });
    expect(await fake(() => json({ nope: 1 })).client.pipelines(7, { perPage: 1 })).toEqual({
      kind: "error",
      message: "unexpected response",
    });
    expect(await fake(() => new Response("<html>", { status: 200 })).client.pipeline(7, 1)).toEqual(
      {
        kind: "error",
        message: "invalid response",
      },
    );
  });

  it("user() reads the token expiry, and null when the endpoint is missing", async () => {
    const withExpiry = fake((url) =>
      url.endsWith("/user") ? json({ username: "h2k" }) : json({ expires_at: "2027-01-01" }),
    );
    expect(await withExpiry.client.user()).toEqual({
      kind: "ok",
      value: { username: "h2k", tokenExpiresAt: Date.parse("2027-01-01") },
    });
    expect(withExpiry.calls.map((c) => c.url)).toEqual([
      "https://gl.example.com/api/v4/user",
      "https://gl.example.com/api/v4/personal_access_tokens/self",
    ]);
    const noExpiry = fake((url) =>
      url.endsWith("/user") ? json({ username: "h2k" }) : json({ expires_at: null }),
    );
    expect(await noExpiry.client.user()).toMatchObject({ value: { tokenExpiresAt: null } });
    const missing = fake((url) =>
      url.endsWith("/user") ? json({ username: "h2k" }) : json({}, 404),
    );
    expect(await missing.client.user()).toEqual({
      kind: "ok",
      value: { username: "h2k", tokenExpiresAt: null },
    });
    const unauth = fake(() => json({}, 401));
    expect(await unauth.client.user()).toEqual({ kind: "unauthorized" });
    expect(unauth.calls).toHaveLength(1);
    const forbidden = fake(() => json({}, 403));
    expect(await forbidden.client.user()).toEqual({ kind: "unauthorized" });
  });

  it("firstFailedJobUrl returns the web_url of the earliest failed job, null without one", async () => {
    const some = fake(() =>
      json([
        { id: 9, web_url: "https://gl.example.com/grp/app/-/jobs/9" },
        { id: 8, web_url: "https://gl.example.com/grp/app/-/jobs/8" },
      ]),
    );
    expect(await some.client.firstFailedJobUrl(7, 104)).toEqual({
      kind: "ok",
      value: "https://gl.example.com/grp/app/-/jobs/8",
    });
    const u = new URL(some.calls[0]?.url as string);
    expect(u.pathname).toBe("/api/v4/projects/7/pipelines/104/jobs");
    expect(u.searchParams.getAll("scope[]")).toEqual(["failed"]);
    expect(u.searchParams.get("include_retried")).toBeNull();
    const none = fake(() => json([]));
    expect(await none.client.firstFailedJobUrl(7, 104)).toEqual({ kind: "ok", value: null });
  });

  it("firstFailedJobUrl picks the earliest required failed job, else the earliest failed one", async () => {
    const job = (id: number, allow_failure?: boolean) => ({
      id,
      web_url: `https://gl.example.com/grp/app/-/jobs/${id}`,
      ...(allow_failure === undefined ? {} : { allow_failure }),
    });
    // GitLab lists jobs newest first
    const mixed = fake(() => json([job(30, false), job(20, true), job(25), job(10, true)]));
    expect(await mixed.client.firstFailedJobUrl(7, 104)).toEqual({
      kind: "ok",
      value: "https://gl.example.com/grp/app/-/jobs/25",
    });
    const allowed = fake(() => json([job(30, true), job(20, true)]));
    expect(await allowed.client.firstFailedJobUrl(7, 104)).toEqual({
      kind: "ok",
      value: "https://gl.example.com/grp/app/-/jobs/20",
    });
  });

  it("user() never rejects the token for a failing expiry lookup", async () => {
    for (const reply of [
      json({}, 401),
      json({}, 403),
      json({}, 500),
      json({}, 429),
      new Response("<html>", { status: 200 }),
      new TypeError("network"),
    ]) {
      const { client } = fake((url) => (url.endsWith("/user") ? json({ username: "h2k" }) : reply));
      expect(await client.user()).toEqual({
        kind: "ok",
        value: { username: "h2k", tokenExpiresAt: null },
      });
    }
  });
});
