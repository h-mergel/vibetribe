import type { TextFilePorts } from "@vibetribe/infra";
import type { Hub } from "./hub";

/** While writes keep failing (locked file, full disk), the next attempt waits at least this long. */
export const KEEP_RETRY_MS = 30_000;

export interface KeepOptions {
  hub: Hub;
  ports: TextFilePorts;
  now: () => number;
  log: (line: string) => void;
  /** absent = always; gates every write */
  canSave?: () => boolean;
}

/**
 * Keeps a part of the hub's memory over restarts: hands the saved text to `restore`, then writes
 * the file on a hub change when `current().key` differs from what is written or `refresh` asks for
 * it. One write at a time; a failed write is retried with a later change, at most every
 * KEEP_RETRY_MS (a clock set back does not delay it). Nothing is written while there never was
 * anything to keep. Failures are logged once; the hub runs on.
 */
export async function keepFile(
  o: KeepOptions & {
    /** names the file in the log */
    name: string;
    /** When the text was saved; null = unreadable content. */
    restore: (text: string) => number | null;
    current: (
      now: number,
      savedAt: number,
    ) => { key: string; text: () => string; refresh?: boolean };
  },
): Promise<void> {
  let savedAt = Number.NEGATIVE_INFINITY;
  let written = o.current(o.now(), savedAt).key;
  try {
    const text = await o.ports.load();
    const at = text === null ? null : o.restore(text);
    if (at !== null) {
      savedAt = at;
      // the file as the hub now holds it (expired entries gone): equal means nothing to write
      written = o.current(o.now(), savedAt).key;
    } else if (text !== null) o.log(`${o.name} file ignored: unreadable content`);
  } catch (err) {
    o.log(`${o.name} file unreadable: ${String(err)}`);
  }
  let writing = false;
  let failing = false;
  let failedAt = Number.NEGATIVE_INFINITY;
  o.hub.onChange(() => {
    // a change during a write is picked up by the next notify (the scans notify every few seconds)
    if (writing || o.canSave?.() === false) return;
    const now = o.now();
    const sinceFailure = now - failedAt;
    if (failing && sinceFailure >= 0 && sinceFailure < KEEP_RETRY_MS) return;
    const { key, text, refresh } = o.current(now, savedAt);
    if (key === written && !refresh) return;
    writing = true;
    o.ports
      .save(text())
      .then(
        () => {
          written = key;
          savedAt = now;
          if (failing) o.log(`${o.name} file saved again`);
          failing = false;
        },
        (err) => {
          if (!failing) o.log(`${o.name} file not saved: ${String(err)}`);
          failing = true;
          failedAt = now;
        },
      )
      .finally(() => {
        writing = false;
      });
  });
}
