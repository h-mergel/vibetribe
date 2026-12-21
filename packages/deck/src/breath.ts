/** One breath: four steps of 300 ms. */
export const BREATH_PERIOD_MS = 1_200;

/** Accent opacity per breath step (handoff Breathing): 4 steps per 1.2 s period. */
export const BREATH_LEVELS = [0.35, 0.675, 1, 0.675] as const;

const STEP_MS = BREATH_PERIOD_MS / BREATH_LEVELS.length;

/** Breath step 0–3 of an episode; step 0 starts with the episode. */
export function breathStep(now: number, since: number): number {
  const phase = (((now - since) % BREATH_PERIOD_MS) + BREATH_PERIOD_MS) % BREATH_PERIOD_MS;
  return Math.floor(phase / STEP_MS) % BREATH_LEVELS.length;
}

export function breathLevel(now: number, since: number): number {
  return BREATH_LEVELS[breathStep(now, since)] ?? 1;
}

/**
 * Start of the current breath step: a breathing key computes its clock at this moment, so the
 * clock only moves with a breath frame and never costs an extra image.
 */
export function breathStepStart(now: number, since: number): number {
  return since + Math.floor((now - since) / STEP_MS) * STEP_MS;
}
