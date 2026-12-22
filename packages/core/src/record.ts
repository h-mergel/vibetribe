import type {
  Agent,
  BackgroundKind,
  BackgroundTask,
  HostKind,
  SessionFileInfo,
  SessionKey,
  WaitReason,
} from "./types";

export type Phase = "idle" | "working" | "done" | "error" | "throttled";

export interface Episode {
  since: number;
  seen: boolean;
}

export interface SessionRecord {
  key: SessionKey;
  hostKind: HostKind;
  agent: Agent;
  /** opencode: the process that reported it last */
  instance: string | null;
  /** a title that came with events; a session file's name wins */
  title: string | null;
  cwd: string;
  file: SessionFileInfo | null;
  fileLinkedAt: number | null;
  phase: Phase;
  /**
   * open wait reasons keyed by `<tool_use_id>`, `name:<agent|main>:<tool|?>` (no tool_use_id),
   * `elicitation` or `file` (the session-file wait)
   */
  waits: Map<string, WaitReason>;
  background: Map<string, BackgroundKind>;
  backgroundChangedAt: number;
  detail: string | null;
  errorType: string | null;
  episode: Episode | null;
  /** the Done or error under an open wait counts as seen once the wait ends */
  seenAfterWait: boolean;
  lastStopAt: number | null;
  /** when the last turn stopped, failed or was throttled */
  turnEndedAt: number | null;
  lastRealPromptAt: number | null;
  createdAt: number;
  lastEventAt: number;
  /** when the user last saw it; null = never */
  seenAt: number | null;
  /** when Claude compacted the conversation outside a turn (idle compaction); null again with the next turn */
  compactedAt: number | null;
}

export const jobsOf = (tasks: BackgroundTask[]): Map<string, BackgroundKind> =>
  new Map(tasks.map((t) => [t.id, t.kind]));

export function newSession(
  key: SessionKey,
  hostKind: HostKind,
  at: number,
  cwd: string,
  agent: Agent = "claude",
): SessionRecord {
  return {
    key,
    hostKind,
    agent,
    instance: null,
    title: null,
    cwd,
    file: null,
    fileLinkedAt: null,
    phase: "idle",
    waits: new Map(),
    background: new Map(),
    backgroundChangedAt: at,
    detail: null,
    errorType: null,
    episode: null,
    seenAfterWait: false,
    lastStopAt: null,
    turnEndedAt: null,
    lastRealPromptAt: null,
    createdAt: at,
    lastEventAt: at,
    seenAt: null,
    compactedAt: null,
  };
}
