import {
  type BackgroundRecord,
  type CompactedMark,
  type CoreEvent,
  type HostSnapshot,
  keyOf,
} from "@vibetribe/core";
import { type BackgroundFile, PendingBackgrounds, type SavedRecord } from "./records";

/** A live job list (Stop, SubagentStop) or the end of the session makes saved jobs obsolete. */
const replacesBackground = (ev: CoreEvent): boolean =>
  (ev.type === "stop" && ev.background !== null) ||
  ev.type === "background_snapshot" ||
  ev.type === "session_end";

/** A turn or the end of the session makes a saved compacted mark obsolete. */
const endsCompacted = (ev: CoreEvent): boolean =>
  ev.type === "prompt_submit" || ev.type === "tool_start" || ev.type === "session_end";

/**
 * Jobs and compacted marks saved before a restart, waiting for the first scan of their host.
 * Callers pass every hook event through `observe` before applying it, so newer facts win.
 */
export class PendingRestore {
  readonly #backgrounds = new PendingBackgrounds();
  /** by session */
  readonly #compacted = new Map<string, CompactedMark>();

  load(file: BackgroundFile, now: number): void {
    this.#backgrounds.load(file, now);
    // no age limit: the session file tells whether a turn ran since (restoreCompacted)
    for (const m of file.compacted ?? []) this.#compacted.set(keyOf(m.key), m);
  }

  observe(ev: CoreEvent): void {
    if (replacesBackground(ev)) this.#backgrounds.drop(keyOf(ev.key));
    else if (ev.type === "subagent_stop") this.#backgrounds.dropTask(keyOf(ev.key), ev.agentId);
    if (endsCompacted(ev)) this.#compacted.delete(keyOf(ev.key));
  }

  /**
   * Removes everything of the scanned host. The jobs come back only for sessions the scan lists;
   * the marks come back unfiltered (the store ignores a session the scan did not list).
   */
  takeForScan(snap: HostSnapshot): { backgrounds: BackgroundRecord[]; compacted: CompactedMark[] } {
    const compacted: CompactedMark[] = [];
    for (const [id, m] of this.#compacted) {
      if (m.key.host !== snap.host) continue;
      this.#compacted.delete(id);
      compacted.push(m);
    }
    return { backgrounds: this.#backgrounds.takeForScan(snap), compacted };
  }

  /** What to save: the live marks plus saved ones still waiting for their scan. */
  compactedMarks(live: CompactedMark[]): CompactedMark[] {
    const ids = new Set(live.map((m) => keyOf(m.key)));
    return [...live, ...[...this.#compacted].filter(([id]) => !ids.has(id)).map(([, m]) => m)];
  }

  /**
   * What to save: the live jobs plus saved ones still waiting for their scan (those carry their
   * original save time and are dropped once it is too old).
   */
  backgrounds(live: SavedRecord[], now: number): SavedRecord[] {
    const ids = new Set(live.map((r) => keyOf(r.key)));
    return [...live, ...this.#backgrounds.all(now).filter((r) => !ids.has(keyOf(r.key)))];
  }
}
