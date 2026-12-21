import type { Health, SourceHealth } from "./state";

interface SourceRecord {
  lastAt: number | null;
  error: string | null;
  inactive: boolean;
}

/** Whether this host's Claude Code hooks are set up; the plugin marks it, the hub only shows it. */
export const SETUP_SOURCE = "setup";

/** Silence after which a source counts as stale, by source kind (the part before the first ':'). */
const STALE_MS: Record<string, number> = {
  sessions: 60_000,
  usage: 15 * 60_000,
  hooks: Number.POSITIVE_INFINITY,
  ingress: Number.POSITIVE_INFINITY,
  [SETUP_SOURCE]: Number.POSITIVE_INFINITY,
};

/** The health record of every source the hub heard of; no clock, `now` is a parameter. */
export class SourceHealthBook {
  readonly #byName = new Map<string, SourceRecord>();

  /** Returns true when the source recovers from an error or from being switched off. */
  ok(name: string, at: number): boolean {
    const prev = this.#byName.get(name);
    this.#byName.set(name, { lastAt: at, error: null, inactive: false });
    return Boolean(prev?.error || prev?.inactive);
  }

  /** Switched off: shown as missing; a reason replaces the error, none keeps it. */
  inactive(name: string, reason?: string): void {
    const prev = this.#byName.get(name) ?? { lastAt: null, error: null };
    this.#byName.set(name, { ...prev, error: reason ?? prev.error, inactive: true });
  }

  error(name: string, message: string): void {
    const prev = this.#byName.get(name) ?? { lastAt: null, error: null, inactive: false };
    this.#byName.set(name, { ...prev, error: message });
  }

  /** Returns true when there was a record to forget. */
  remove(name: string): boolean {
    return this.#byName.delete(name);
  }

  view(now: number): Record<string, SourceHealth> {
    const out: Record<string, SourceHealth> = {};
    for (const [name, rec] of this.#byName) {
      const staleMs = STALE_MS[name.split(":")[0] ?? ""] ?? 60_000;
      let health: Health = "ok";
      if (rec.inactive || rec.error || rec.lastAt === null) health = "missing";
      else if (now - rec.lastAt > staleMs) health = "stale";
      out[name] = { health, lastAt: rec.lastAt, error: rec.error };
    }
    return out;
  }
}
