import type { UnitView } from "@vibetribe/pipelines";

/** More breathing keys would take the whole frame budget and stop the clocks of the others. */
export const MAX_BREATHING = 2;

export interface BreathCandidate {
  keyId: string;
  unit: UnitView | null;
}

/**
 * The keys that breathe: at most MAX_BREATHING keys showing an unseen failure, the most urgent
 * unit first. `units` are in urgency order; ties keep the order of `keys`.
 */
export function breathingKeys(
  keys: readonly BreathCandidate[],
  units: readonly UnitView[],
): Set<string> {
  const rank = new Map(units.map((u, i) => [u.id, i]));
  return new Set(
    keys
      .filter((k) => k.unit?.state === "failed" && !k.unit.seen)
      .map((k) => ({ id: k.keyId, rank: rank.get(k.unit?.id ?? "") ?? units.length }))
      .sort((a, b) => a.rank - b.rank)
      .slice(0, MAX_BREATHING)
      .map((k) => k.id),
  );
}
