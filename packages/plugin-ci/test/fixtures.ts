import type { GitlabView, PipelinesState, UnitView } from "@vibetribe/pipelines";

export const T0 = Date.UTC(2026, 11, 18, 0, 0, 0);
export const MIN = 60_000;

export const unit = (id: string, over: Partial<UnitView> = {}): UnitView => ({
  id,
  projectId: 1,
  projectName: "shop-api",
  label: id,
  main: false,
  own: false,
  schedule: false,
  state: "running",
  fixRunning: false,
  seen: false,
  since: T0 - 30_000,
  target: { projectId: 1, pipelineId: 7, webUrl: "https://gitlab.example/p/7", failed: false },
  ...over,
});

export const failed = (id: string, over: Partial<UnitView> = {}): UnitView =>
  unit(id, { state: "failed", ...over });

export const gitlab = (units: UnitView[], over: Partial<GitlabView> = {}): GitlabView => ({
  user: "h2k",
  tokenExpiresAt: null,
  units,
  projects: [{ id: 1, name: "shop-api", error: null, lastAt: null }],
  ...over,
});

/** A healthy pass at `T0` with these units in urgency order. */
export const on = (
  units: UnitView[],
  record: Partial<PipelinesState["record"]> = {},
  view: Partial<GitlabView> = {},
): PipelinesState => ({
  view: gitlab(units, view),
  record: { lastAt: T0, error: null, ...record },
  now: T0,
});
