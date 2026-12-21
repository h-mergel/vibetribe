/** The commands a root script runs, each `[file, ...args]`, or why it cannot. */
export declare function planOf(
  command: string,
  argv: readonly string[],
): { steps: string[][] } | { error: string };
