import type { Variant } from "./model";

type RowCount = 3 | 4 | 5;

/**
 * Baselines of the status rows by row count; the alert line at the bottom moves them up. Three
 * rows (a Mac without GitLab) keep the four-row spacing, centred on the four rows' middle.
 */
interface RowTables {
  alert: Record<RowCount, readonly number[]>;
  calm: Record<RowCount, readonly number[]>;
}

const ROWS: Record<Variant, RowTables> = {
  // comfortable: only the expanded tile lists every row
  comfortable: {
    alert: { 3: [44, 68, 92], 4: [32, 56, 80, 104], 5: [26, 46, 66, 86, 106] },
    calm: { 3: [50, 78, 106], 4: [36, 64, 92, 120], 5: [32, 55, 78, 101, 124] },
  },
  compact: {
    alert: { 3: [42, 66, 90], 4: [30, 54, 78, 102], 5: [26, 46, 66, 86, 106] },
    calm: { 3: [47, 74, 101], 4: [33, 60, 87, 114], 5: [29, 52, 75, 98, 121] },
  },
};

/**
 * The y of each status row: a fifth row (CI, only while GitLab is on) tightens the rows, fewer
 * than four take the three-row table. The renderer draws at most five rows.
 */
export function statusRowYs(variant: Variant, count: number, alert: boolean): number[] {
  const tables = ROWS[variant][alert ? "alert" : "calm"];
  return [...tables[count > 4 ? 5 : count === 4 ? 4 : 3]];
}
