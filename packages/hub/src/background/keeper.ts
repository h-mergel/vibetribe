import type { CompactedMark } from "@vibetribe/core";
import type { TextFilePorts } from "@vibetribe/infra";
import { type KeepOptions, keepFile } from "../keep-file";
import {
  BACKGROUND_REFRESH_MS,
  parseBackgrounds,
  type SavedRecord,
  serializeBackgrounds,
} from "./records";

/** Port to the saved background jobs (%APPDATA%\vibetribe\background.json in the plugin). */
export type BackgroundPorts = TextFilePorts;

/** Compared by content: a waiting record turning live keeps its jobs, so it is no change. */
const keyOf = (records: SavedRecord[], compacted: CompactedMark[]): string =>
  JSON.stringify([records.map(({ savedAt: _, ...r }) => r), compacted]);

/**
 * Background jobs and compacted marks survive a restart. Call it before the first scan. While jobs
 * run the file is also rewritten every BACKGROUND_REFRESH_MS, so `savedAt` tells the next start how
 * long the hub was gone.
 */
export function keepBackgrounds(o: KeepOptions): Promise<void> {
  return keepFile({
    ...o,
    name: "background",
    restore: (text) => {
      const file = parseBackgrounds(text);
      if (file) o.hub.restoreBackgrounds(file, o.now());
      return file?.savedAt ?? null;
    },
    current: (now, savedAt) => {
      const records = o.hub.backgrounds(now);
      const compacted = o.hub.compactedMarks();
      return {
        key: keyOf(records, compacted),
        text: () => serializeBackgrounds({ savedAt: now, records, compacted }),
        refresh: records.length > 0 && now - savedAt >= BACKGROUND_REFRESH_MS,
      };
    },
  });
}
