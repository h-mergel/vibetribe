import type { Variant } from "../variant";

type RowCount = 3 | 4;

/**
 * Baselines of the status rows by row count; the alert line at the bottom moves them up. Three
 * rows (a Mac) keep the four-row spacing, centred on the four rows' middle.
 */
interface RowTables {
  alert: Record<RowCount, readonly number[]>;
  calm: Record<RowCount, readonly number[]>;
}

const ROWS: Record<Variant, RowTables> = {
  // comfortable: only the expanded tile lists every row
  comfortable: {
    alert: { 3: [44, 68, 92], 4: [32, 56, 80, 104] },
    calm: { 3: [50, 78, 106], 4: [36, 64, 92, 120] },
  },
  compact: {
    alert: { 3: [42, 66, 90], 4: [30, 54, 78, 102] },
    calm: { 3: [47, 74, 101], 4: [33, 60, 87, 114] },
  },
};

/**
 * The y of each status row: four rows (Windows) or the three-row table (a Mac); the renderer
 * draws at most four rows.
 */
export function statusRowYs(variant: Variant, count: number, alert: boolean): number[] {
  const tables = ROWS[variant][alert ? "alert" : "calm"];
  return [...tables[count >= 4 ? 4 : 3]];
}
