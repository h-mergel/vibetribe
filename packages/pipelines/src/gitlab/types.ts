/** What a pipeline means to the deck; GitLab's finer states are folded into these five. */
export type PipelineStatus = "failed" | "manual" | "running" | "success" | "canceled";

export interface PipelineInfo {
  id: number;
  projectId: number;
  ref: string;
  status: PipelineStatus;
  source: string;
  webUrl: string;
  /** ms epoch */
  updatedAt: number;
  /** ms epoch */
  finishedAt: number | null;
  /** The user who started the pipeline, when GitLab names one. */
  username: string | null;
}

export interface ProjectInfo {
  id: number;
  name: string;
  path: string;
  defaultBranch: string;
}

export type GitlabResult<T> =
  | { kind: "ok"; value: T }
  | { kind: "unauthorized" }
  | { kind: "not_found" }
  | { kind: "rate_limited"; retryAfterMs: number | null }
  | { kind: "error"; message: string };
