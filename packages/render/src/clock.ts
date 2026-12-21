/** Clock and count words both families share. */

/**
 * Seconds waited since `since`, as the clock shows them: below one minute in steps of
 * `clockStepS`; never negative (clock jumps).
 */
export function waitSeconds(since: number, at: number, clockStepS: 1 | 2 = 1): number {
  const s = Math.max(0, Math.floor((at - since) / 1000));
  return s < 60 ? s - (s % clockStepS) : s;
}

/**
 * Wait clock as [number, unit]: "42 s" for the first minute, then "3 min", from 60 min "1:05 h",
 * from 10 h "12 h".
 */
export function clockParts(wait: number): [string, string] {
  const sec = Math.max(0, Math.floor(wait));
  if (sec >= 36_000) return [String(Math.floor(sec / 3600)), "h"];
  if (sec >= 3600) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return [`${h}:${m < 10 ? "0" : ""}${m}`, "h"];
  }
  if (sec >= 60) return [String(Math.floor(sec / 60)), "min"];
  return [String(sec), "s"];
}

export function clampNum(v: number): string {
  return v > 99 ? "99+" : String(v);
}
