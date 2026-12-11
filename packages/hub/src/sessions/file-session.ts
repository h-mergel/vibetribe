import type { SessionFileInfo } from "@vibetribe/core";
import { parseSessionFile, pidFromFileName, type SessionFile } from "./parse";
import type { DirPort } from "./sources";

/** The process or file vanished between two steps — expected, not an error. */
export const isGone = (err: unknown): boolean => {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code === "ENOENT" || code === "ESRCH";
};

export const pidsOf = (names: string[]): number[] =>
  names.map(pidFromFileName).filter((p): p is number => p !== null);

/**
 * Reads the session file at `path` (the caller builds it for its platform). Returns null when the
 * file vanished, is unparseable (e.g. half-written) or names a different pid; other errors are thrown.
 */
export async function readSessionFile(
  fs: DirPort,
  path: string,
  pid: number,
): Promise<SessionFile | null> {
  let text: string;
  try {
    text = await fs.read(path);
  } catch (err) {
    if (isGone(err)) return null;
    throw err;
  }
  const parsed = parseSessionFile(text);
  return parsed && parsed.info.pid === pid ? parsed : null;
}

/** Last successfully parsed info of a verified session, with the start time it was verified against. */
export interface LastGood {
  info: SessionFileInfo;
  procStart: string;
}

export function prune<V>(map: Map<number, V>, keep: ReadonlySet<number>): void {
  for (const pid of map.keys()) if (!keep.has(pid)) map.delete(pid);
}

/** How long a pid without a resolvable creation time is not queried again. */
export const UNRESOLVED_TTL_MS = 60_000;
