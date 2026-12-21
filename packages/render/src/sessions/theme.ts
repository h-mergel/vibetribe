import type { SessionState } from "@vibetribe/core";
import type { ColorToken, GlyphName } from "../theme";

export interface StateStyle {
  word: string;
  color: ColorToken;
  glyph: GlyphName;
}

/** State word, accent and glyph per session state (handoff README › Sprache, Symbole). */
export const STATES: Record<SessionState, StateStyle> = {
  needs_permission: { word: "Approve", color: "permission", glyph: "diamond" },
  needs_input: { word: "Input", color: "input", glyph: "bubble" },
  error: { word: "Error", color: "error", glyph: "octagon" },
  done_unseen: { word: "Done", color: "done", glyph: "check" },
  throttled: { word: "Limited", color: "throttled", glyph: "hourglass" },
  working: { word: "Working", color: "working", glyph: "dots" },
  background: { word: "jobs", color: "working", glyph: "pie" },
  idle: { word: "Idle", color: "idle", glyph: "dash" },
  no_signal: { word: "Offline", color: "offline", glyph: "unplugged" },
};

/** The state word of a slot: an idle session Claude compacted in the background says "Compact" (the full word does not fit). */
export const stateWord = (m: { state: SessionState; compacted?: boolean }, word: string): string =>
  m.state === "idle" && m.compacted ? "Compact" : word;

/** Short forms of details; anything else (tool names) is shown as it is. */
export const DETAIL: Readonly<Record<string, string>> = {
  server_error: "Server",
  billing_error: "Billing",
  rate_limit: "Rate limit",
  overloaded: "Overloaded",
  Subagent: "Subagent",
  Kompaktiert: "Compacting",
};
