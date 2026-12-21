import type { Breath } from "../src/sessions/fromCore";

/** Stand-in for the caller's breath: a fixed level, the clock at the start of a 300 ms step. */
export const stepBreath =
  (now: number, level = 1): Breath =>
  (since) => ({ level, clockAt: since + Math.floor((now - since) / 300) * 300 });

/** For tiles that must not breathe: asking for a breath is a bug. */
export const noBreath: Breath = () => {
  throw new Error("breath asked for a tile that does not breathe");
};
