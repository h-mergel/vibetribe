import { describe, expect, it } from "vitest";
import {
  applyEvent,
  applyFile,
  deriveState,
  newSession,
  type SessionRecord,
  waitReasonFor,
} from "../src/session";
import type { CoreEvent, SessionState } from "../src/types";
import { type EventInput, ev, file, KEY } from "./helpers";

const fresh = (at = 0) => newSession(KEY, "wsl", at, "/home/h/atlas");

describe("turns", () => {
  it("prompt -> working, stop -> done_unseen, seen -> idle", () => {
    const s = fresh();
    expect(deriveState(s)).toBe("idle");
    applyEvent(s, ev({ type: "prompt_submit", at: 1_000, auto: false }));
    expect(deriveState(s)).toBe("working");
    applyEvent(s, ev({ type: "stop", at: 5_000, background: [] }));
    expect(deriveState(s)).toBe("done_unseen");
    expect(s.episode).toEqual({ since: 5_000, seen: false });
    applyEvent(s, ev({ type: "seen", at: 6_000 }));
    expect(deriveState(s)).toBe("idle");
  });

  it("prompt_submit marks the current episode as seen", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "stop", at: 1_000, background: [] }));
    applyEvent(s, ev({ type: "prompt_submit", at: 2_000, auto: false }));
    expect(s.episode?.seen).toBe(true);
    expect(deriveState(s)).toBe("working");
  });

  it("compaction during a turn shows Kompaktiert as detail", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "prompt_submit", at: 1_000, auto: false }));
    applyEvent(s, ev({ type: "compact", at: 2_000 }));
    expect(deriveState(s)).toBe("working");
    expect(s.detail).toBe("Kompaktiert");
  });

  // seen on Desktop: Stop, session file idle, then PreCompact ~100 ms later and nothing after it
  it("compaction after the turn ended keeps the finished state", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "prompt_submit", at: 1_000, auto: false }));
    applyEvent(s, ev({ type: "stop", at: 5_000, background: [] }));
    applyFile(s, file({ status: "idle" }), 5_000);
    applyEvent(s, ev({ type: "compact", at: 5_100 }));
    expect(deriveState(s)).toBe("done_unseen");
    expect(s.detail).toBeNull();
    applyEvent(s, ev({ type: "seen", at: 6_000 }));
    applyEvent(s, ev({ type: "compact", at: 7_000 }));
    expect(deriveState(s)).toBe("idle");
  });

  it("a compaction outside a turn marks the session compacted until the next turn", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "stop", at: 1_000, background: [] }));
    applyEvent(s, ev({ type: "compact", at: 2_000 }));
    expect(s.compactedAt).toBe(2_000);
    applyEvent(s, ev({ type: "prompt_submit", at: 3_000, auto: false }));
    expect(s.compactedAt).toBeNull();
  });

  it("a compaction during a turn does not mark the session compacted", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "prompt_submit", at: 1_000, auto: false }));
    applyEvent(s, ev({ type: "compact", at: 2_000 }));
    applyEvent(s, ev({ type: "stop", at: 3_000, background: [] }));
    expect(s.compactedAt).toBeNull();
  });

  it("a session file turning busy ends the compacted mark", () => {
    const s = fresh();
    applyFile(s, file({ status: "idle" }), 1);
    applyEvent(s, ev({ type: "compact", at: 2 }));
    applyFile(s, file({ status: "busy" }), 3);
    expect(s.compactedAt).toBeNull();
  });

  it("tool_start sets working with the tool as detail", () => {
    const s = fresh();
    applyEvent(
      s,
      ev({ type: "tool_start", at: 1, toolName: "Bash", toolUseId: "t1", agentId: null }),
    );
    expect(deriveState(s)).toBe("working");
    expect(s.detail).toBe("Bash");
  });
});

describe("waits", () => {
  it("permission request starts one episode; later duplicate triggers do not restart it", () => {
    const s = fresh();
    applyEvent(
      s,
      ev({ type: "tool_start", at: 1_000, toolName: "Bash", toolUseId: "t1", agentId: null }),
    );
    applyEvent(s, ev({ type: "wait_start", at: 1_100, reason: "permission", waitId: "t1" }));
    expect(deriveState(s)).toBe("needs_permission");
    expect(s.episode).toEqual({ since: 1_100, seen: false });
    applyEvent(s, ev({ type: "wait_start", at: 7_100, reason: "permission", waitId: null }));
    expect(s.episode).toEqual({ since: 1_100, seen: false });
  });

  it("tool_end of the waiting tool ends the wait, including anonymous duplicates", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "wait_start", at: 1, reason: "permission", waitId: "t1" }));
    applyEvent(s, ev({ type: "wait_start", at: 2, reason: "permission", waitId: null }));
    applyEvent(
      s,
      ev({ type: "tool_end", at: 3, toolName: "Bash", toolUseId: "t1", agentId: null }),
    );
    expect(deriveState(s)).toBe("idle");
  });

  it("a tool_start arriving after the permission request does not clear it", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "wait_start", at: 1, reason: "permission", waitId: "t1" }));
    applyEvent(
      s,
      ev({ type: "tool_start", at: 2, toolName: "Bash", toolUseId: "t1", agentId: null }),
    );
    expect(deriveState(s)).toBe("needs_permission");
  });

  it("parallel subagents: one approval does not clear the other open request", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "prompt_submit", at: 0, auto: false }));
    applyEvent(s, ev({ type: "wait_start", at: 1, reason: "permission", waitId: "t1" }));
    applyEvent(s, ev({ type: "wait_start", at: 2, reason: "permission", waitId: "t2" }));
    applyEvent(
      s,
      ev({ type: "tool_start", at: 3, toolName: "Read", toolUseId: "t3", agentId: "a2" }),
    );
    expect(deriveState(s)).toBe("needs_permission");
    applyEvent(
      s,
      ev({ type: "tool_end", at: 4, toolName: "Bash", toolUseId: "t1", agentId: "a1" }),
    );
    expect(deriveState(s)).toBe("needs_permission");
    applyEvent(
      s,
      ev({ type: "tool_end", at: 5, toolName: "Bash", toolUseId: "t2", agentId: "a2" }),
    );
    expect(deriveState(s)).toBe("working");
  });

  it("a subagent's tool_end does not clear an anonymous wait of the main agent", () => {
    const s = fresh();
    applyEvent(
      s,
      ev({
        type: "wait_start",
        at: 1,
        reason: "permission",
        waitId: null,
        toolName: "Bash",
        agentId: null,
      }),
    );
    applyEvent(
      s,
      ev({ type: "tool_end", at: 2, toolName: "Read", toolUseId: "t9", agentId: "a2" }),
    );
    expect(deriveState(s)).toBe("needs_permission");
    applyEvent(
      s,
      ev({ type: "tool_end", at: 3, toolName: "Bash", toolUseId: "t1", agentId: null }),
    );
    expect(deriveState(s)).toBe("idle");
  });

  it("a subagent's tool_end does not clear the session-file wait", () => {
    const s = fresh();
    applyFile(s, file({ status: "idle" }), 1);
    applyFile(s, file({ status: "waiting", waitingFor: "permission prompt" }), 2);
    applyEvent(
      s,
      ev({ type: "tool_end", at: 3, toolName: "Read", toolUseId: "t9", agentId: "a2" }),
    );
    expect(deriveState(s)).toBe("needs_permission");
  });

  it("permission outranks input", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "wait_start", at: 1, reason: "input", waitId: "elicitation" }));
    expect(deriveState(s)).toBe("needs_input");
    applyEvent(s, ev({ type: "wait_start", at: 2, reason: "permission", waitId: "t1" }));
    expect(deriveState(s)).toBe("needs_permission");
    applyEvent(s, ev({ type: "wait_end", at: 3, waitId: "elicitation" }));
    expect(deriveState(s)).toBe("needs_permission");
  });

  it("stop clears all waits", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "wait_start", at: 1, reason: "permission", waitId: "t1" }));
    applyEvent(s, ev({ type: "stop", at: 2, background: [] }));
    expect(deriveState(s)).toBe("done_unseen");
  });

  it("ignores an anonymous notification wait while another wait is open (probe B)", () => {
    const s = fresh();
    applyEvent(
      s,
      ev({
        type: "wait_start",
        at: 1,
        reason: "permission",
        waitId: null,
        toolName: "Bash",
        agentId: "a1",
      }),
    );
    applyEvent(s, ev({ type: "wait_start", at: 8_000, reason: "permission", waitId: null }));
    applyEvent(
      s,
      ev({ type: "tool_end", at: 9_000, toolName: "Bash", toolUseId: "t1", agentId: "a1" }),
    );
    expect(deriveState(s)).toBe("idle");
  });

  it("keeps an anonymous notification wait when nothing else is open", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "wait_start", at: 1, reason: "permission", waitId: null }));
    expect(deriveState(s)).toBe("needs_permission");
  });

  it("keeps an anonymous wait with a tool name even while another wait is open", () => {
    const s = fresh();
    applyEvent(
      s,
      ev({
        type: "wait_start",
        at: 1,
        reason: "permission",
        waitId: null,
        toolName: "Bash",
        agentId: "a1",
      }),
    );
    applyEvent(
      s,
      ev({
        type: "wait_start",
        at: 2,
        reason: "permission",
        waitId: null,
        toolName: "Bash",
        agentId: "a2",
      }),
    );
    applyEvent(
      s,
      ev({ type: "tool_end", at: 3, toolName: "Bash", toolUseId: "t1", agentId: "a1" }),
    );
    expect(deriveState(s)).toBe("needs_permission");
  });

  it("keeps a named elicitation wait while another wait is open", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "wait_start", at: 1, reason: "permission", waitId: "t1" }));
    applyEvent(s, ev({ type: "wait_start", at: 2, reason: "input", waitId: "elicitation" }));
    applyEvent(
      s,
      ev({ type: "tool_end", at: 3, toolName: "Bash", toolUseId: "t1", agentId: null }),
    );
    expect(deriveState(s)).toBe("needs_input");
  });
});

describe("errors", () => {
  it("rate_limit is throttled (no alarm episode) and quota_resumed resumes work", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "stop_failure", at: 1, error: "rate_limit" }));
    expect(deriveState(s)).toBe("throttled");
    expect(s.episode).toBeNull();
    applyEvent(s, ev({ type: "quota_resumed", at: 2 }));
    expect(deriveState(s)).toBe("working");
  });

  it("throttle_start (quota auto-resume pending) is throttled until quota_resumed", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "throttle_start", at: 1 }));
    expect(deriveState(s)).toBe("throttled");
    expect(s.errorType).toBe("quota");
    applyEvent(s, ev({ type: "quota_resumed", at: 2 }));
    expect(deriveState(s)).toBe("working");
  });

  it("billing_error is an error episode, cleared by the next tool_start", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "stop_failure", at: 10, error: "billing_error" }));
    expect(deriveState(s)).toBe("error");
    expect(s.episode).toEqual({ since: 10, seen: false });
    applyEvent(
      s,
      ev({ type: "tool_start", at: 20, toolName: "Read", toolUseId: "t1", agentId: null }),
    );
    expect(deriveState(s)).toBe("working");
    expect(s.errorType).toBeNull();
  });
});

describe("stop dedupe (automatic turns)", () => {
  it("a second stop within 10 s without a real prompt keeps the seen episode", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "stop", at: 1_000, background: [] }));
    applyEvent(s, ev({ type: "seen", at: 2_000 }));
    applyEvent(s, ev({ type: "prompt_submit", at: 3_000, auto: true }));
    applyEvent(s, ev({ type: "stop", at: 5_000, background: [] }));
    expect(deriveState(s)).toBe("idle");
  });

  it("an automatic turn keeps an unseen episode unseen", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "stop", at: 1_000, background: [] }));
    applyEvent(s, ev({ type: "prompt_submit", at: 3_000, auto: true }));
    applyEvent(s, ev({ type: "stop", at: 5_000, background: [] }));
    expect(deriveState(s)).toBe("done_unseen");
    expect(s.episode?.since).toBe(1_000);
  });

  it("a real prompt in between starts a new episode", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "stop", at: 1_000, background: [] }));
    applyEvent(s, ev({ type: "seen", at: 2_000 }));
    applyEvent(s, ev({ type: "prompt_submit", at: 3_000, auto: false }));
    applyEvent(s, ev({ type: "stop", at: 5_000, background: [] }));
    expect(deriveState(s)).toBe("done_unseen");
    expect(s.episode?.since).toBe(5_000);
  });

  it("a stop after more than 10 s starts a new episode", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "stop", at: 1_000, background: [] }));
    applyEvent(s, ev({ type: "seen", at: 2_000 }));
    applyEvent(s, ev({ type: "stop", at: 20_000, background: [] }));
    expect(deriveState(s)).toBe("done_unseen");
  });
});

describe("background jobs", () => {
  it("done with running jobs: done_unseen, then background after seen, idle when empty", () => {
    const s = fresh();
    applyEvent(
      s,
      ev({
        type: "stop",
        at: 1,
        background: [
          { id: "b1", kind: "shell" },
          { id: "a1", kind: "agent" },
        ],
      }),
    );
    expect(deriveState(s)).toBe("done_unseen");
    expect(s.background.size).toBe(2);
    applyEvent(s, ev({ type: "seen", at: 2 }));
    expect(deriveState(s)).toBe("background");
    applyEvent(s, ev({ type: "subagent_stop", at: 3, agentId: "a1" }));
    expect(s.background.size).toBe(1);
    expect(deriveState(s)).toBe("background");
    applyEvent(s, ev({ type: "stop", at: 60_000, background: [] }));
    applyEvent(s, ev({ type: "seen", at: 60_001 }));
    expect(deriveState(s)).toBe("idle");
  });

  it("background_snapshot replaces the job set (SubagentStop carries the full list)", () => {
    const s = fresh();
    applyEvent(
      s,
      ev({
        type: "stop",
        at: 1,
        background: [
          { id: "a1", kind: "agent" },
          { id: "b1", kind: "shell" },
        ],
      }),
    );
    applyEvent(s, ev({ type: "seen", at: 2 }));
    applyEvent(
      s,
      ev({ type: "background_snapshot", at: 3, background: [{ id: "b1", kind: "shell" }] }),
    );
    expect([...s.background.keys()]).toEqual(["b1"]);
    expect(s.backgroundChangedAt).toBe(3);
    applyEvent(s, ev({ type: "background_snapshot", at: 4, background: [] }));
    expect(deriveState(s)).toBe("idle");
  });

  it("background_snapshot bumps backgroundChangedAt only when the job set changes", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "stop", at: 1, background: [{ id: "b1", kind: "shell" }] }));
    applyEvent(
      s,
      ev({ type: "background_snapshot", at: 5, background: [{ id: "b1", kind: "shell" }] }),
    );
    expect(s.backgroundChangedAt).toBe(1);
    applyEvent(
      s,
      ev({ type: "background_snapshot", at: 9, background: [{ id: "b1", kind: "agent" }] }),
    );
    expect(s.backgroundChangedAt).toBe(9);
  });

  it("stop without a background list keeps the current set", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "subagent_start", at: 1, agentId: "a1" }));
    applyEvent(s, ev({ type: "stop", at: 2, background: null }));
    expect(s.background.size).toBe(1);
  });

  it("subagent_start while working shows Subagent as detail", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "prompt_submit", at: 1, auto: false }));
    applyEvent(s, ev({ type: "subagent_start", at: 2, agentId: "a1" }));
    expect(s.detail).toBe("Subagent");
  });

  const subagentTool = (at: number) =>
    ev({ type: "tool_start", at, toolName: "Read", toolUseId: "t9", agentId: "a1" });

  it("a background subagent's tool call keeps Done, and background after it was seen", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "stop", at: 1, background: [{ id: "a1", kind: "agent" }] }));
    applyEvent(s, subagentTool(2));
    expect(deriveState(s)).toBe("done_unseen");
    expect(s.detail).toBeNull();
    applyEvent(s, ev({ type: "seen", at: 3 }));
    applyEvent(s, subagentTool(4));
    expect(deriveState(s)).toBe("background");
  });

  it("a background subagent's tool call keeps the main session's error", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "stop_failure", at: 1, error: "server_error" }));
    applyEvent(s, subagentTool(2));
    expect(deriveState(s)).toBe("error");
    expect(s.errorType).toBe("server_error");
  });

  it("a subagent's tool call during a turn shows its tool", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "prompt_submit", at: 1, auto: false }));
    applyEvent(s, subagentTool(2));
    expect(deriveState(s)).toBe("working");
    expect(s.detail).toBe("Read");
  });

  describe("a permission of a background subagent", () => {
    const ask = (at: number, waitId: string) =>
      ev({ type: "wait_start", at, reason: "permission", waitId, toolName: "Bash", agentId: "a1" });
    const answer = (at: number, toolUseId: string) =>
      ev({ type: "tool_end", at, toolName: "Bash", toolUseId, agentId: "a1" });
    const job = [{ id: "a1", kind: "agent" as const }];

    it.each([true, false])("once answered leaves Done seen (seen before: %s)", (seen) => {
      const s = fresh();
      applyEvent(s, ev({ type: "stop", at: 1, background: job }));
      if (seen) applyEvent(s, ev({ type: "seen", at: 2 }));
      applyEvent(s, ask(3, "t1"));
      applyEvent(s, ask(4, "t2"));
      applyEvent(s, answer(5, "t1"));
      expect(deriveState(s)).toBe("needs_permission");
      expect(s.episode?.seen).toBe(false);
      applyEvent(s, answer(6, "t2"));
      expect(deriveState(s)).toBe("background");
    });

    const waiting = (at: number) => (s: SessionRecord) =>
      applyFile(s, file({ status: "waiting", waitingFor: "permission prompt" }), at);
    const idle = (at: number) => (s: SessionRecord) => applyFile(s, file({ status: "idle" }), at);
    const event = (e: CoreEvent) => (s: SessionRecord) => applyEvent(s, e);

    it.each<[string, ((s: SessionRecord) => void)[]]>([
      [
        "event, then file; answer, then idle",
        [event(ask(3, "t1")), waiting(4), event(answer(5, "t1")), idle(6)],
      ],
      [
        "file, then event; idle, then answer",
        [waiting(3), event(ask(4, "t1")), idle(5), event(answer(6, "t1"))],
      ],
      ["file only", [waiting(3), idle(4)]],
    ])("leaves a seen Done and a seen error seen: %s", (_name, steps) => {
      for (const end of [
        ev({ type: "stop", at: 1, background: job }),
        ev({ type: "stop_failure", at: 1, error: "server_error" }),
      ]) {
        const s = fresh();
        applyFile(s, file({ status: "idle" }), 0);
        applyEvent(s, end);
        applyEvent(s, ev({ type: "seen", at: 2 }));
        for (const step of steps) step(s);
        expect(deriveState(s)).toBe(end.type === "stop" ? "background" : "error");
        expect(s.episode?.seen).toBe(true);
      }
    });

    it("answered by event counts as seen also when the file wait ends later", () => {
      const s = fresh();
      applyFile(s, file({ status: "idle" }), 0);
      applyEvent(s, ev({ type: "stop", at: 1, background: job }));
      for (const step of [event(ask(3, "t1")), waiting(4), event(answer(5, "t1")), idle(6)])
        step(s);
      expect(deriveState(s)).toBe("background");
    });

    it.each<[string, (s: SessionRecord) => void]>([
      ["the next idle read", idle(12)],
      [
        "a late tool_end of the turn",
        event(ev({ type: "tool_end", at: 12, toolName: "Bash", toolUseId: "t0", agentId: null })),
      ],
    ])("a stale waiting read after Stop leaves Done unseen after %s", (_name, after) => {
      const s = fresh();
      applyFile(s, file({ status: "idle" }), 0);
      applyEvent(s, ev({ type: "stop", at: 10, background: job }));
      waiting(9)(s);
      expect(deriveState(s)).toBe("needs_permission");
      after(s);
      expect(deriveState(s)).toBe("done_unseen");
    });

    it("once answered leaves an error seen", () => {
      const s = fresh();
      applyEvent(s, ev({ type: "stop_failure", at: 1, error: "server_error" }));
      applyEvent(s, ev({ type: "seen", at: 2 }));
      applyEvent(s, ask(3, "t1"));
      applyEvent(s, answer(4, "t1"));
      expect(deriveState(s)).toBe("error");
      expect(s.episode?.seen).toBe(true);
    });
  });

  it.each<[EventInput, SessionState]>([
    [{ type: "stop", at: 20_000, background: [] }, "done_unseen"],
    [{ type: "stop_failure", at: 20_000, error: "server_error" }, "error"],
  ])("the end of a turn that itself clears a wait is news: %o", (end, state) => {
    const s = fresh();
    applyEvent(s, ev({ type: "stop", at: 1, background: [] }));
    applyEvent(s, ev({ type: "seen", at: 2 }));
    applyEvent(s, ev({ type: "wait_start", at: 3, reason: "permission", waitId: "t1" }));
    applyEvent(s, ev(end));
    expect(deriveState(s)).toBe(state);
    expect(s.episode).toEqual({ since: 20_000, seen: false });
  });
});

describe("session file", () => {
  it("first sighting of a file-origin session recovers its state", () => {
    const busy = newSession(KEY, "wsl", 0, "");
    applyFile(busy, file({ status: "busy" }), 1);
    expect(deriveState(busy)).toBe("working");
    const waiting = newSession(KEY, "wsl", 0, "");
    applyFile(waiting, file({ status: "waiting", waitingFor: "permission prompt" }), 1);
    expect(deriveState(waiting)).toBe("needs_permission");
  });

  it("first sighting of a waiting file also counts for hook-first sessions", () => {
    const s = fresh();
    applyEvent(
      s,
      ev({ type: "tool_start", at: 1, toolName: "Bash", toolUseId: "t1", agentId: null }),
    );
    applyFile(s, file({ status: "waiting", waitingFor: "permission prompt" }), 2);
    expect(deriveState(s)).toBe("needs_permission");
    expect(s.episode).toEqual({ since: 2, seen: false });
  });

  it("waiting -> busy ends the wait (answered in the terminal or app) and resumes work", () => {
    const s = fresh();
    applyFile(s, file({ status: "busy" }), 1);
    applyEvent(s, ev({ type: "wait_start", at: 2, reason: "permission", waitId: "t1" }));
    applyFile(s, file({ status: "waiting", waitingFor: "permission prompt" }), 3);
    applyFile(s, file({ status: "busy" }), 4);
    expect(deriveState(s)).toBe("working");
  });

  it("idle -> busy without hooks (e.g. Mac file delta) means working", () => {
    const s = fresh();
    applyFile(s, file({ status: "idle" }), 1);
    applyFile(s, file({ status: "busy" }), 2);
    expect(deriveState(s)).toBe("working");
  });

  it("busy -> idle while working means the turn was interrupted (Esc)", () => {
    const s = fresh();
    applyFile(s, file({ status: "busy" }), 1);
    applyEvent(s, ev({ type: "prompt_submit", at: 2, auto: false }));
    applyFile(s, file({ status: "idle" }), 3);
    expect(deriveState(s)).toBe("idle");
  });

  it("idle -> waiting adds a file wait that a tool_end clears", () => {
    const s = fresh();
    applyFile(s, file({ status: "idle" }), 1);
    applyFile(s, file({ status: "waiting", waitingFor: "input needed" }), 2);
    expect(deriveState(s)).toBe("needs_input");
    applyEvent(
      s,
      ev({ type: "tool_end", at: 3, toolName: "AskUserQuestion", toolUseId: "q1", agentId: null }),
    );
    expect(deriveState(s)).toBe("idle");
  });

  it("file busy after an error resumes working", () => {
    const s = fresh();
    applyFile(s, file({ status: "idle" }), 1);
    applyEvent(s, ev({ type: "stop_failure", at: 2, error: "server_error" }));
    applyFile(s, file({ status: "busy" }), 3);
    expect(deriveState(s)).toBe("working");
  });

  it("idle -> idle with a newer status time while working means a quick Esc", () => {
    const s = fresh();
    applyFile(s, file({ status: "idle", statusAt: 100 }), 1);
    applyEvent(s, ev({ type: "prompt_submit", at: 2, auto: false }));
    applyFile(s, file({ status: "idle", statusAt: 200 }), 3);
    expect(deriveState(s)).toBe("idle");
  });

  it.each<[string, number | undefined, number | undefined]>([
    ["is unchanged (stale read right after the prompt)", 100, 100],
    ["went back", 100, 50],
    ["is missing in the earlier read", undefined, 200],
    ["is missing in the later read", 100, undefined],
  ])("idle -> idle keeps working when the status time %s", (_name, first, second) => {
    const s = fresh();
    const idle = (statusAt: number | undefined) =>
      file({ status: "idle", ...(statusAt === undefined ? {} : { statusAt }) });
    applyFile(s, idle(first), 1);
    applyEvent(s, ev({ type: "prompt_submit", at: 2, auto: false }));
    applyFile(s, idle(second), 3);
    expect(deriveState(s)).toBe("working");
  });

  it("the end of the previous turn, first seen after a new prompt, yields to the next busy read", () => {
    const s = fresh();
    applyFile(s, file({ status: "idle", statusAt: 100 }), 1);
    applyEvent(s, ev({ type: "prompt_submit", at: 2, auto: false }));
    applyEvent(s, ev({ type: "stop", at: 3, background: [] }));
    applyEvent(s, ev({ type: "prompt_submit", at: 4, auto: false }));
    applyFile(s, file({ status: "idle", statusAt: 200 }), 5);
    applyFile(s, file({ status: "busy", statusAt: 300 }), 6);
    expect(deriveState(s)).toBe("working");
  });

  describe.each<[string, EventInput, SessionState]>([
    ["done", { type: "stop", at: 10, background: [] }, "done_unseen"],
    ["error", { type: "stop_failure", at: 10, error: "server_error" }, "error"],
    ["throttled", { type: "stop_failure", at: 10, error: "rate_limit" }, "throttled"],
  ])("a busy read against a fresh %s", (_name, end, state) => {
    const ended = () => {
      const s = fresh();
      applyFile(s, file({ status: "idle", statusAt: 100 }), 1);
      applyEvent(s, ev({ type: "prompt_submit", at: 5, auto: false }));
      applyEvent(s, ev(end));
      return s;
    };

    it.each([9, 10])("changes nothing when its scan started at %i, not after the end", (at) => {
      const s = ended();
      applyFile(s, file({ status: "busy", statusAt: 200 }), at);
      expect(deriveState(s)).toBe(state);
      applyFile(s, file({ status: "idle", statusAt: 300 }), 11);
      expect(deriveState(s)).toBe(state);
    });

    it("sets working once a later scan confirms it", () => {
      const s = ended();
      applyFile(s, file({ status: "busy", statusAt: 200 }), 9);
      applyFile(s, file({ status: "busy", statusAt: 200 }), 11);
      expect(deriveState(s)).toBe("working");
    });
  });

  it("a stale busy as the first read keeps Done and lets a later busy read set working", () => {
    const s = fresh();
    applyEvent(s, ev({ type: "stop", at: 10, background: [] }));
    applyFile(s, file({ status: "busy" }), 9);
    expect(deriveState(s)).toBe("done_unseen");
    applyFile(s, file({ status: "busy" }), 11);
    expect(deriveState(s)).toBe("working");
  });

  it.each<[string, "idle" | "busy"]>([
    ["idle -> idle with a newer status time", "idle"],
    ["busy -> idle", "busy"],
  ])("%s ends an open permission too (quick Esc)", (_name, first) => {
    const s = fresh();
    applyFile(s, file({ status: first, statusAt: 100 }), 1);
    applyEvent(s, ev({ type: "prompt_submit", at: 2, auto: false }));
    applyEvent(s, ev({ type: "wait_start", at: 3, reason: "permission", waitId: "t1" }));
    applyFile(s, file({ status: "idle", statusAt: 200 }), 4);
    expect(deriveState(s)).toBe("idle");
    // the idle was the end of the previous turn: a request that is really open shows in the file
    const waiting = { waitingFor: "permission prompt", statusAt: 300 };
    applyFile(s, file({ status: "waiting", ...waiting }), 5);
    expect(deriveState(s)).toBe("needs_permission");
  });

  it("a busy read after Done counts although a subagent event came after its scan started", () => {
    const s = fresh();
    applyFile(s, file({ status: "idle" }), 1);
    applyEvent(s, ev({ type: "stop", at: 10, background: [] }));
    applyEvent(s, ev({ type: "subagent_stop", at: 30, agentId: "a1" }));
    applyFile(s, file({ status: "busy" }), 20);
    expect(deriveState(s)).toBe("working");
  });

  it("a busy read far before the end of the turn means the clock was set back, and counts", () => {
    const busyAt = (at: number) => {
      const s = fresh();
      applyFile(s, file({ status: "idle" }), 1);
      applyEvent(s, ev({ type: "stop", at: 3_600_000, background: [] }));
      applyFile(s, file({ status: "busy" }), at);
      return deriveState(s);
    };
    expect(busyAt(3_540_000)).toBe("done_unseen");
    expect(busyAt(3_539_999)).toBe("working");
  });

  it("maps waitingFor to a wait reason", () => {
    expect(waitReasonFor("permission prompt")).toBe("permission");
    expect(waitReasonFor("sandbox request")).toBe("permission");
    expect(waitReasonFor("input needed")).toBe("input");
    expect(waitReasonFor("dialog open")).toBe("input");
    expect(waitReasonFor(null)).toBe("input");
  });
});
