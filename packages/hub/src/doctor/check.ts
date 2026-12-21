/** An error's code such as "EBUSY", or "error": never its text, which can hold paths. */
export const codeOf = (err: unknown): string =>
  (err as NodeJS.ErrnoException | null)?.code ?? "error";

/** A value from a foreign format for a detail: quoted when it is a plain word, else never shown. */
export const wordOf = (value: string): string =>
  /^[a-z_]{1,32}$/.test(value) ? JSON.stringify(value) : "a non-word value";

/** "3.5 h" between `at` and `now`, for details such as "newest 3.5 h ago". */
export const hoursBetween = (at: number, now: number): string =>
  `${(Math.abs(now - at) / 3_600_000).toFixed(1)} h`;
