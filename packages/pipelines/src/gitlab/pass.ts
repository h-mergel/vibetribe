import { INVALID_RESPONSE, UNEXPECTED_RESPONSE } from "@vibetribe/infra";
import { GITLAB_TLS_ERROR } from "../domain/health";
import type { GitlabResult } from "./types";

/** Total limit of one pass; calls still waiting then are skipped. */
export const GITLAB_PASS_MS = 20_000;
/** Calls at once within one pass. */
export const GITLAB_CONCURRENCY = 4;

/** Messages the client produces; anything else is replaced so no URL or token reaches a log. */
const SAFE_MESSAGES: ReadonlySet<string> = new Set([
  "timeout",
  "network error",
  GITLAB_TLS_ERROR,
  INVALID_RESPONSE,
  UNEXPECTED_RESPONSE,
]);
export const safeMessage = (m: string): string =>
  SAFE_MESSAGES.has(m) || /^HTTP \d{3}$/.test(m) ? m : "request failed";

/**
 * One pass: at most GITLAB_CONCURRENCY calls at once and a total limit of GITLAB_PASS_MS. Calls
 * still waiting at the deadline are skipped; calls in flight then are given up (each is bounded
 * by the client's own 10 s timeout). 429 and other errors are collected for the backoff.
 */
export class Pass {
  readonly #waiting: ((slot: boolean) => void)[] = [];
  readonly #deadline: Promise<null>;
  readonly #timer: ReturnType<typeof setTimeout>;
  #active = 0;
  #expired = false;
  skipped = 0;
  /** A call answered 401/403: one project's, or the token was revoked; `/user` tells them apart. */
  unauthorized = false;
  failure: { message: string; retryAfterMs: number | null } | null = null;

  constructor() {
    let fire!: () => void;
    this.#deadline = new Promise((r) => {
      fire = () => r(null);
    });
    this.#timer = setTimeout(() => {
      this.#expire();
      fire();
    }, GITLAB_PASS_MS);
  }

  get expired(): boolean {
    return this.#expired;
  }

  #expire(): void {
    this.#expired = true;
    for (const w of this.#waiting.splice(0)) w(false);
  }

  close(): void {
    clearTimeout(this.#timer);
    this.#expire();
  }

  /** A free slot; a waiting call inherits the slot of the one that ends, so the limit holds. */
  async #acquire(): Promise<boolean> {
    if (this.#expired) return false;
    if (this.#active < GITLAB_CONCURRENCY) {
      this.#active++;
      return true;
    }
    return new Promise((r) => this.#waiting.push(r));
  }

  #release(): void {
    const next = this.#waiting.shift();
    if (next) next(true);
    else this.#active--;
  }

  /** The call's result, or null when it was skipped at the deadline. */
  async run<T>(fn: () => Promise<GitlabResult<T>>): Promise<GitlabResult<T> | null> {
    if (!(await this.#acquire())) {
      this.skipped++;
      return null;
    }
    let r: GitlabResult<T> | null;
    try {
      r = await Promise.race([
        fn().catch((): GitlabResult<T> => ({ kind: "error", message: "request failed" })),
        this.#deadline,
      ]);
    } finally {
      this.#release();
    }
    if (r === null) {
      this.skipped++;
      return null;
    }
    if (r.kind === "rate_limited") {
      this.#fail("rate limited", r.retryAfterMs);
    } else if (r.kind === "error") {
      this.#fail(safeMessage(r.message), null);
    } else if (r.kind === "unauthorized") {
      this.unauthorized = true;
    }
    return r;
  }

  #fail(message: string, retryAfterMs: number | null): void {
    const before = this.failure?.retryAfterMs ?? null;
    const after = retryAfterMs === null ? before : Math.max(before ?? 0, retryAfterMs);
    this.failure = { message: this.failure?.message ?? message, retryAfterMs: after };
  }
}
