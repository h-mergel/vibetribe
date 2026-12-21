import { errorName, type TextFilePorts } from "@vibetribe/infra";
import { createGitlabClient, type GitlabClient } from "../gitlab/api";
import { GITLAB_SLOW_MS, GitlabPoller, type GitlabStorePorts } from "../gitlab/poller";
import type { PipelinesBoard } from "./state";

export interface GitlabRuntimeConfig {
  origin: string;
  token: string;
  projects: number[];
  storage: TextFilePorts;
}

export interface RunningPipelines {
  /**
   * Starts polling (or replaces the setup) or stops it. Null stops the loop and clears the board;
   * nothing stays scheduled and a pass still running publishes, saves and calls nothing more.
   */
  set(c: GitlabRuntimeConfig | null): void;
  /** Presses on pipeline keys; null while nothing polls. */
  readonly api: {
    seen(id: string): Promise<void>;
    refreshUnit(id: string): Promise<void>;
    targetUrl(id: string): Promise<string | null>;
  } | null;
  /** Ends the loop for good; later `set` calls do nothing. */
  stop(): void;
}

/** Polls GitLab into `board`, one pass at a time: the next pass is scheduled only once the current one resolved. */
export function startPipelines(o: {
  board: PipelinesBoard;
  log: (l: string) => void;
  now: () => number;
  later: (ms: number, f: () => void) => { cancel(): void };
  createClient?: typeof createGitlabClient;
}): RunningPipelines {
  const { board, log, now, later } = o;
  const makeClient = o.createClient ?? createGitlabClient;
  let stopped = false;
  let gen = 0;
  let timer: { cancel(): void } | null = null;
  let poller: GitlabPoller | null = null;

  const halt = (): void => {
    gen++;
    timer?.cancel();
    timer = null;
    poller = null;
  };

  const set = (cfg: GitlabRuntimeConfig | null): void => {
    if (stopped) return;
    halt();
    if (!cfg) {
      board.clear();
      return;
    }
    const mine = gen;
    const current = (): boolean => mine === gen && !stopped;
    let real: GitlabClient;
    try {
      real = makeClient({ origin: cfg.origin, token: cfg.token });
    } catch {
      log("gitlab: invalid address");
      board.clear();
      board.markError("invalid address");
      return;
    }
    // A pass that outlives its setup must neither reach the network with the old token nor overwrite its successor's saved state.
    const stoppedResult = { kind: "error", message: "stopped" } as const;
    const client = Object.fromEntries(
      (Object.keys(real) as (keyof GitlabClient)[]).map((k) => [
        k,
        // biome-ignore lint/suspicious/noExplicitAny: forwards every client method unchanged
        async (...a: any[]) => (current() ? (real[k] as any)(...a) : stoppedResult),
      ]),
    ) as unknown as GitlabClient;
    const storage: GitlabStorePorts = {
      load: () => cfg.storage.load(),
      save: async (text) => {
        if (current()) await cfg.storage.save(text);
      },
    };
    const p = new GitlabPoller({
      client,
      origin: cfg.origin,
      projects: cfg.projects,
      storage,
      log,
      now,
      sink: {
        gitlab: (v) => {
          if (current()) board.gitlab(v);
        },
        markOk: (at) => {
          if (current()) board.markOk(at);
        },
        markError: (message) => {
          if (current()) board.markError(message);
        },
      },
    });
    poller = p;
    const loop = async (): Promise<void> => {
      timer = null;
      if (!current()) return;
      let delay = GITLAB_SLOW_MS;
      try {
        delay = await p.poll(now());
      } catch (err) {
        log(`gitlab poll failed: ${errorName(err)}`);
        try {
          if (current()) board.markError("poll failed");
        } catch {
          // keep the retry
        }
      }
      if (current()) timer = later(delay, () => void loop());
    };
    void (async () => {
      try {
        await p.start();
      } catch (err) {
        log(`gitlab store unreadable: ${errorName(err)}`);
      }
      if (current()) timer = later(0, () => void loop());
    })();
  };

  const api: NonNullable<RunningPipelines["api"]> = {
    seen: async (id) => void (await poller?.seen(id, now())),
    refreshUnit: async (id) => void (await poller?.refreshUnit(id, now())),
    targetUrl: async (id) => (await poller?.targetUrl(id)) ?? null,
  };

  return {
    set,
    get api() {
      return poller ? api : null;
    },
    stop: () => {
      stopped = true;
      halt();
    },
  };
}
