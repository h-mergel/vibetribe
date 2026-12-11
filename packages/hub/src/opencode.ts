import type { CoreEvent, SessionKey } from "@vibetribe/core";
import type { OpencodeEnvelope, OpencodeEvent, OpencodeItem } from "@vibetribe/protocol";

/**
 * opencode's sessions form a host of their own: the scans of Claude Code's session files end every
 * session of their host they do not list.
 */
export const opencodeKey = (env: OpencodeEnvelope, item: OpencodeItem): SessionKey => ({
  host: `opencode:${env.source.host}`,
  sessionId: item.session.id,
});

function coreEvent(e: OpencodeEvent) {
  switch (e.type) {
    case "started":
      return { type: "prompt_submit", auto: false } as const;
    case "tool":
      return { type: "tool_start", toolName: e.id ?? "", toolUseId: null, agentId: null } as const;
    case "permission":
    case "input":
      return { type: "wait_start", reason: e.type, waitId: e.id } as const;
    case "answered":
      return e.id === null ? null : ({ type: "wait_end", waitId: e.id } as const);
    case "throttled":
      return { type: "throttle_start" } as const;
    case "resumed":
      return { type: "quota_resumed" } as const;
    case "done":
      return { type: "stop", background: null } as const;
    case "failed":
      return { type: "stop_failure", error: e.id ?? "unknown" } as const;
    case "interrupted":
      return { type: "interrupted" } as const;
    case "ended":
      return { type: "session_end", reason: null } as const;
    case "titled":
      return null;
  }
}

/** Maps one session's events of an opencode envelope onto domain events. */
export function normalizeOpencode(
  env: OpencodeEnvelope,
  item: OpencodeItem,
  at: number,
): CoreEvent[] {
  const base = {
    key: opencodeKey(env, item),
    hostKind: env.source.os,
    agent: "opencode",
    instance: env.instance,
    at,
    cwd: item.session.cwd,
  } as const;
  const out: CoreEvent[] = [];
  for (const e of item.events) {
    const core = coreEvent(e);
    if (core) out.push({ ...base, ...core });
  }
  // last: a title never creates a session, so it follows the event that does
  const { title } = item.session;
  if (title) out.push({ ...base, type: "renamed", title });
  return out;
}
