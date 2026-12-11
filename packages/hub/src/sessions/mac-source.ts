import { posix } from "node:path";
import type { HostKind, HostSnapshot, SessionFileInfo } from "@vibetribe/core";
import {
  isGone,
  type LastGood,
  pidsOf,
  prune,
  readSessionFile,
  UNRESOLVED_TTL_MS,
} from "./file-session";
import { type DirPort, describeError, type SessionSource } from "./sources";

export interface MacSourcePorts {
  dir: string;
  fs: DirPort;
  isAlive(pid: number): boolean;
  /** pid -> start time as Claude Code writes it to `procStart`, one batched query; rejects when it fails */
  startTimes(pids: number[]): Promise<Map<number, string>>;
  log(line: string): void;
}

const errorCode = (err: unknown): string => {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code ? String(code) : describeError(err);
};

/** Sessions of this Mac; a file belongs to the live process when its `procStart` equals the `ps` start time. */
export class MacSessionSource implements SessionSource {
  readonly name = "sessions:mac";
  readonly host = "mac";
  readonly hostKind: HostKind = "mac";
  readonly #p: MacSourcePorts;
  /** pid -> start time of the live process, queried once per pid */
  readonly #started = new Map<number, string>();
  /** pid -> time until which the start time is not queried again (negative cache) */
  readonly #unresolvedUntil = new Map<number, number>();
  /** pid -> last good info; a snapshot must not lose live sessions on a transient read failure */
  readonly #lastGood = new Map<number, LastGood>();
  /** a failing `ps` is logged once until it succeeds again */
  #psFailing = false;

  constructor(p: MacSourcePorts) {
    this.#p = p;
  }

  async scan(now: number): Promise<HostSnapshot> {
    const live = pidsOf(await this.#list()).filter((pid) => this.#p.isAlive(pid));
    const liveSet = new Set(live);
    prune(this.#started, liveSet);
    prune(this.#unresolvedUntil, liveSet);
    prune(this.#lastGood, liveSet);
    await this.#resolveStartTimes(live, now);

    const sessions: SessionFileInfo[] = [];
    for (const pid of live) {
      const info = await this.#sessionOf(pid);
      if (info) sessions.push(info);
    }
    return { host: this.host, hostKind: this.hostKind, at: now, sessions };
  }

  /** A missing sessions dir (fresh machine) is an empty listing. */
  async #list(): Promise<string[]> {
    try {
      return await this.#p.fs.list(this.#p.dir);
    } catch (err) {
      if (isGone(err)) return [];
      throw err;
    }
  }

  async #resolveStartTimes(live: number[], now: number): Promise<void> {
    const unknown = live.filter(
      (pid) => !this.#started.has(pid) && (this.#unresolvedUntil.get(pid) ?? 0) <= now,
    );
    if (unknown.length === 0) return;
    let times: Map<number, string>;
    try {
      times = await this.#p.startTimes(unknown);
    } catch (err) {
      // no negative cache: the pids are asked again next scan
      if (!this.#psFailing) this.#p.log(`ps failed: ${errorCode(err)}`);
      this.#psFailing = true;
      return;
    }
    this.#psFailing = false;
    for (const pid of unknown) {
      const start = times.get(pid);
      if (start === undefined) this.#unresolvedUntil.set(pid, now + UNRESOLVED_TTL_MS);
      else {
        this.#started.set(pid, start);
        this.#unresolvedUntil.delete(pid);
      }
    }
  }

  async #sessionOf(pid: number): Promise<SessionFileInfo | null> {
    const start = this.#started.get(pid);
    // no start time (yet): nothing to verify against, so never carry forward
    if (start === undefined) return null;

    const file = await readSessionFile(this.#p.fs, posix.join(this.#p.dir, `${pid}.json`), pid);
    if (!file) {
      const good = this.#lastGood.get(pid);
      return good && good.procStart === start ? good.info : null;
    }
    if (file.procStart === start) {
      this.#lastGood.set(pid, { info: file.info, procStart: start });
      return file.info;
    }
    // pid reuse or stale cache: re-query the start time next scan
    if (file.procStart !== null) {
      this.#started.delete(pid);
      this.#lastGood.delete(pid);
    }
    return null;
  }
}
