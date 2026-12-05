import type { AuthState, ExtraView, SessionView, WindowId, WindowView } from "@vibetribe/core";
import type { GitlabView } from "./gitlab/poller";

export type Health = "ok" | "stale" | "missing";

export interface SourceHealth {
  health: Health;
  lastAt: number | null;
  error: string | null;
}

export interface RecentEvent {
  at: number;
  host: string;
  sessionId: string;
  name: string;
}

/** What the hub knows at one moment: the deck draws it, /debug and /debug/state.json show it. */
export interface HubState {
  now: number;
  sessions: SessionView[];
  /** Code sessions pinned in Claude Desktop: Desktop ids (`local_…`) in sidebar order. */
  pins: string[];
  limits: {
    fiveHour: WindowView | null;
    sevenDay: WindowView | null;
    noWindow: WindowId[];
    extra: ExtraView | null;
    auth: AuthState;
    /** When the login itself runs out (ms epoch); null: unknown. */
    loginExpiresAt: number | null;
  };
  sources: Record<string, SourceHealth>;
  /** The GitLab pipelines (opt-in); null exactly when GitLab is off. */
  gitlab: GitlabView | null;
  recent: RecentEvent[];
  invalidEnvelopes: number;
}
