import type { GitlabTokens } from "./tokens";

const RETRY_MS = 30_000;
const RETRY_MAX_MS = 600_000;

export type Later = (ms: number, f: () => void) => { cancel: () => void };

export interface TokenReaderDeps {
  tokens: Pick<GitlabTokens, "load">;
  later: Later;
  /** the owner decides whether a token is still wanted and calls `read` again */
  onRetry: () => void;
  log: (l: string) => void;
}

/** Reads the stored token; after a failed read it asks for another one, later each time. */
export class TokenReader {
  readonly #d: TokenReaderDeps;
  #delay = RETRY_MS;
  #due: { cancel: () => void } | null = null;
  #stopped = false;

  constructor(d: TokenReaderDeps) {
    this.#d = d;
  }

  async read(origin: string): Promise<string | null> {
    this.#cancel();
    try {
      const token = await this.#d.tokens.load(origin);
      this.#delay = RETRY_MS;
      return token;
    } catch {
      this.#d.log("gitlab token: unreadable");
      if (this.#stopped) return null;
      this.#due = this.#d.later(this.#delay, this.#d.onRetry);
      this.#delay = Math.min(this.#delay * 2, RETRY_MAX_MS);
      return null;
    }
  }

  /** For good: a read still running arms no further one. */
  stop(): void {
    this.#stopped = true;
    this.#cancel();
  }

  #cancel(): void {
    this.#due?.cancel();
    this.#due = null;
  }
}
