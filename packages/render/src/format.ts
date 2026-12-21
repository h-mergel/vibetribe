/** Wall-clock time "14:32" for "As of 14:32" (24 h, in the given time zone). */
export function formatClock(ms: number, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone }).format(
    ms,
  );
}
