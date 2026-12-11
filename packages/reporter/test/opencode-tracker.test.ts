import { describe, expect, it } from "vitest";
import { OpencodeTracker, type SessionInfo, sessionInfo } from "../src/opencode/tracker";

const ROOT: SessionInfo = { id: "ses_r", parentID: null, cwd: "/w/atlas", title: "Atlas" };
const CHILD: SessionInfo = { id: "ses_c", parentID: "ses_r", cwd: "/w/atlas", title: "sub" };

function setup(infos: SessionInfo[] = [ROOT, CHILD]) {
  const out: string[] = [];
  const t = new OpencodeTracker((session, e) =>
    out.push(`${session.id} ${e.type}${e.id ? ` ${e.id}` : ""}`),
  );
  const asked: string[] = [];
  const lookup = async (id: string) => {
    asked.push(id);
    return infos.find((i) => i.id === id) ?? null;
  };
  const on = (type: string, data: unknown) => t.handle(type, data, lookup);
  return { t, out, asked, on };
}
const R = { sessionID: "ses_r" };
const C = { sessionID: "ses_c" };

describe("OpencodeTracker", () => {
  it("reports a turn with its tool and permission", async () => {
    const { out, on, asked } = setup();
    await on("session.execution.started", R);
    await on("session.tool.input.started", { ...R, id: "call_1", name: "shell" });
    await on("permission.asked", { ...R, id: "per_1", action: "shell", resources: ["rm -rf x"] });
    await on("permission.replied", { ...R, requestID: "per_1", reply: "once" });
    await on("session.execution.succeeded", R);
    expect(out).toEqual([
      "ses_r started",
      "ses_r tool shell",
      "ses_r permission per_1",
      "ses_r answered per_1",
      "ses_r done",
    ]);
    expect(asked).toEqual(["ses_r"]);
  });

  it("reports a question as input until it is answered or cancelled", async () => {
    const { out, on } = setup();
    for (const [id, end] of [
      ["frm_1", "form.replied"],
      ["frm_2", "form.cancelled"],
    ] as const) {
      await on("form.created", { form: { id, sessionID: "ses_r", title: "Questions" } });
      await on(end, { id, ...R });
    }
    expect(out).toEqual([
      "ses_r input frm_1",
      "ses_r answered frm_1",
      "ses_r input frm_2",
      "ses_r answered frm_2",
    ]);
  });

  it("an answer to a request it never saw is not reported", async () => {
    const { out, on } = setup();
    await on("permission.replied", { ...R, requestID: "per_9", reply: "once" });
    expect(out).toEqual([]);
  });

  it.each([
    ["provider.rate-limit", "rate_limit"],
    ["provider.overloaded", "overloaded"],
    ["provider.invalid-request", "invalid_request"],
    ["Something free text!", "error"],
    [undefined, "error"],
  ])("reports the failure %s as %s", async (type, code) => {
    const { out, on } = setup();
    await on("session.execution.failed", { ...R, error: { type, message: "secret text" } });
    expect(out).toEqual([`ses_r failed ${code}`]);
  });

  it("reports an interruption", async () => {
    const { out, on } = setup();
    await on("session.execution.interrupted", { ...R, reason: "user" });
    expect(out).toEqual(["ses_r interrupted"]);
  });

  it("a rate limit throttles once until the next step; other retries are no news", async () => {
    const { out, on } = setup();
    await on("session.retry.scheduled", { ...R, error: { type: "provider.internal" } });
    await on("session.step.started", R);
    await on("session.retry.scheduled", { ...R, error: { type: "provider.rate-limit" } });
    await on("session.step.started", R);
    await on("session.step.started", R);
    expect(out).toEqual(["ses_r throttled", "ses_r resumed"]);
  });

  it("a subagent's turn is silent, its requests belong to the main session", async () => {
    const { out, on } = setup();
    await on("session.execution.started", C);
    await on("session.tool.input.started", { ...C, id: "x", name: "read" });
    await on("permission.asked", { ...C, id: "per_c" });
    await on("permission.asked", { ...C, id: "per_d" });
    await on("permission.replied", { ...C, requestID: "per_d" });
    await on("session.execution.interrupted", C);
    expect(out).toEqual([
      "ses_r permission per_c",
      "ses_r permission per_d",
      "ses_r answered per_d",
      "ses_r answered per_c",
    ]);
  });

  it("a background subagent's request outlives the main session's turns", async () => {
    const { t, out, on } = setup();
    await on("session.execution.started", R);
    await on("permission.asked", { ...C, id: "per_c" });
    await on("session.execution.succeeded", R);
    expect(t.open()).toMatchObject([{ events: [{ type: "permission", id: "per_c" }] }]);
    await on("session.execution.started", R);
    await on("session.execution.interrupted", C);
    expect(out).toEqual([
      "ses_r started",
      "ses_r permission per_c",
      "ses_r done",
      "ses_r permission per_c",
      "ses_r started",
      "ses_r permission per_c",
      "ses_r answered per_c",
    ]);
  });

  it("a deleted session takes its subagents' requests with it", async () => {
    const { t, out, on } = setup();
    await on("permission.asked", { ...C, id: "per_c" });
    await on("session.deleted", R);
    expect(out).toEqual(["ses_r permission per_c", "ses_r ended"]);
    expect(t.open()).toEqual([]);
  });

  it("follows a new title and the end of a session", async () => {
    const { t, out, on } = setup();
    await on("session.execution.started", R);
    await on("session.renamed", { ...R, title: "New name" });
    await on("session.execution.started", C);
    await on("session.renamed", { ...C, title: "sub name" });
    await on("session.deleted", R);
    expect(out).toEqual(["ses_r started", "ses_r titled", "ses_r ended"]);
    expect(t.open()).toEqual([]);
  });

  it("an archived session leaves as well", async () => {
    const { out, on } = setup();
    await on("session.archived", R);
    expect(out).toEqual(["ses_r ended"]);
  });

  it("lists what is open, for a hub that starts later", async () => {
    const { t, on } = setup();
    await on("session.execution.started", R);
    await on("permission.asked", { ...R, id: "per_1" });
    await on("permission.asked", { ...R, id: "per_2" });
    await on("permission.replied", { ...R, requestID: "per_1" });
    expect(t.open()).toEqual([
      {
        session: { id: "ses_r", cwd: "/w/atlas", title: "Atlas" },
        events: [
          { type: "started", id: null },
          { type: "permission", id: "per_2" },
        ],
      },
    ]);
    await on("session.execution.succeeded", R);
    expect(t.open()).toEqual([]);
  });

  it("a session opencode cannot look up is shown all the same", async () => {
    const { out, on } = setup([]);
    await on("session.execution.started", R);
    expect(out).toEqual(["ses_r started"]);
  });

  it("ignores everything else and data of another shape", async () => {
    const { out, on } = setup();
    for (const [type, data] of [
      ["session.text.delta", { ...R, delta: "secret" }],
      ["session.execution.started", null],
      ["session.execution.started", { sessionID: 7 }],
      ["permission.asked", R],
      ["form.created", { form: null }],
      ["session.tool.input.started", R],
    ] as const)
      await on(type, data);
    expect(out).toEqual([]);
  });

  it("parents that form a circle end the search", async () => {
    const { out, on } = setup([
      { id: "ses_a", parentID: "ses_b", cwd: "", title: null },
      { id: "ses_b", parentID: "ses_a", cwd: "", title: null },
    ]);
    await on("permission.asked", { sessionID: "ses_a", id: "per_1" });
    expect(out).toHaveLength(1);
  });
});

describe("sessionInfo", () => {
  it("reads a session with or without a data wrapper", () => {
    const raw = { id: "ses_1", parentID: "ses_0", title: "T", location: { directory: "/w" } };
    const info = { id: "ses_1", parentID: "ses_0", title: "T", cwd: "/w" };
    expect(sessionInfo(raw)).toEqual(info);
    expect(sessionInfo({ data: raw })).toEqual(info);
    expect(sessionInfo({ id: "ses_1" })).toEqual({
      id: "ses_1",
      parentID: null,
      title: null,
      cwd: "",
    });
    expect(sessionInfo(null)).toBeNull();
    expect(sessionInfo({})).toBeNull();
  });
});
