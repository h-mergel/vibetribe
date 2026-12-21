import type { SourceRecord } from "../domain/health";
import type { GitlabSink, GitlabView } from "../gitlab/poller";

export interface PipelinesState {
  view: GitlabView | null;
  record: SourceRecord;
  now: number;
}

const EMPTY_RECORD: SourceRecord = { lastAt: null, error: null };

/** GitLab's view and source record in process, for the pipeline keys to read. */
export class PipelinesBoard implements GitlabSink {
  readonly #listeners = new Set<() => void>();
  readonly #onListenerError: ((err: unknown) => void) | undefined;
  #view: GitlabView | null = null;
  #record: SourceRecord = EMPTY_RECORD;

  constructor(opts: { onListenerError?: (err: unknown) => void } = {}) {
    this.#onListenerError = opts.onListenerError;
  }

  gitlab(view: GitlabView): void {
    this.#view = view;
    this.#notify();
  }

  markOk(at: number): void {
    this.#record = { lastAt: at, error: null };
    this.#notify();
  }

  markError(message: string): void {
    this.#record = { ...this.#record, error: message };
    this.#notify();
  }

  /** Drops the view and the record; listeners hear of it only when there was something. */
  clear(): void {
    if (this.#view === null && this.#record === EMPTY_RECORD) return;
    this.#view = null;
    this.#record = EMPTY_RECORD;
    this.#notify();
  }

  state(now: number): PipelinesState {
    return { view: this.#view, record: { ...this.#record }, now };
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** A throwing listener must not stop the others or the poll loop that called the sink. */
  #notify(): void {
    for (const fn of this.#listeners) {
      try {
        fn();
      } catch (err) {
        this.#onListenerError?.(err);
      }
    }
  }
}
