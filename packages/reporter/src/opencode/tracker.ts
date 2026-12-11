import {
  isObj,
  MAX_ITEMS,
  MAX_STRING,
  type Obj,
  type OpencodeEvent,
  type OpencodeItem,
} from "@vibetribe/protocol";

export interface SessionInfo {
  id: string;
  /** set for a subagent's session */
  parentID: string | null;
  cwd: string;
  title: string | null;
}

/** null: opencode does not know the session */
export type Lookup = (id: string) => Promise<SessionInfo | null>;
export type Emit = (session: OpencodeItem["session"], event: OpencodeEvent) => void;

interface Wait {
  type: "permission" | "input";
  /** the session that asked */
  from: string;
  /** the main session that shows it */
  root: string;
}

/** opencode's events the tracker acts on. */
export const TRACKED_EVENTS = [
  "session.renamed",
  "session.deleted",
  "session.archived",
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.step.started",
  "session.tool.input.started",
  "session.retry.scheduled",
  "permission.asked",
  "permission.replied",
  "form.created",
  "form.replied",
  "form.cancelled",
] as const;

const MAX_DEPTH = 10;
/** Machine codes only, never free text. */
const CODE = /^[a-z_]{1,32}$/;
const THROTTLES = new Set(["rate_limit", "overloaded"]);

const str = (v: unknown): string | null =>
  typeof v === "string" && v.length > 0 ? v.slice(0, MAX_STRING) : null;

/** `provider.rate-limit` → `rate_limit` */
function errorCode(error: unknown): string {
  const type = isObj(error) && typeof error.type === "string" ? error.type : "";
  const code = type.replace(/^provider\./, "").replaceAll("-", "_");
  return CODE.test(code) ? code : "error";
}

/** A session as opencode's API returns it, with or without a `data` wrapper. */
export function sessionInfo(raw: unknown): SessionInfo | null {
  const s: unknown = isObj(raw) && isObj(raw.data) ? raw.data : raw;
  if (!isObj(s)) return null;
  const id = str(s.id);
  if (id === null) return null;
  const location: Obj = isObj(s.location) ? s.location : {};
  return {
    id,
    parentID: str(s.parentID),
    cwd: str(location.directory) ?? "",
    title: str(s.title),
  };
}

/**
 * Turns opencode's event stream into what the hub shows. Takes ids, the tool's name, the session's
 * title and folder and nothing else: the texts of a conversation never leave this class.
 */
export class OpencodeTracker {
  readonly #emit: Emit;
  readonly #infos = new Map<string, SessionInfo>();
  /** open requests by id */
  readonly #waits = new Map<string, Wait>();
  /** main sessions with a running turn */
  readonly #running = new Set<string>();
  readonly #throttled = new Set<string>();

  constructor(emit: Emit) {
    this.#emit = emit;
  }

  /** What is open now, for a hub that missed the events. */
  open(): OpencodeItem[] {
    const roots = new Set([...this.#running, ...[...this.#waits.values()].map((w) => w.root)]);
    return [...roots].map((root) => {
      const events = this.#waitsOf(root);
      if (this.#running.has(root)) events.unshift({ type: "started", id: null });
      return { session: this.#session(root), events: events.slice(0, MAX_ITEMS) };
    });
  }

  async handle(type: string, data: unknown, lookup: Lookup): Promise<void> {
    if (!isObj(data) || !TRACKED_EVENTS.some((t) => t === type)) return;
    const source = isObj(data.form) ? data.form : data;
    const id = str(source.sessionID);
    if (id === null) return;
    if (type === "session.renamed") return this.#renamed(id, str(data.title));
    const root = await this.#rootOf(id, lookup);
    const own = root === id;
    switch (type) {
      case "session.execution.started":
        if (own) {
          this.#running.add(root);
          this.#sendTurn(root, { type: "started", id: null });
        }
        return;
      case "session.tool.input.started": {
        const name = str(data.name);
        if (own && name) this.#send(root, { type: "tool", id: name });
        return;
      }
      case "permission.asked":
        return this.#asked(id, root, "permission", str(data.id));
      case "form.created":
        return this.#asked(id, root, "input", str(source.id));
      case "permission.replied":
        return this.#answered(str(data.requestID));
      case "form.replied":
      case "form.cancelled":
        return this.#answered(str(data.id));
      case "session.retry.scheduled":
        if (own && THROTTLES.has(errorCode(data.error)) && !this.#throttled.has(root)) {
          this.#throttled.add(root);
          this.#send(root, { type: "throttled", id: null });
        }
        return;
      case "session.step.started":
        if (own && this.#throttled.delete(root)) this.#send(root, { type: "resumed", id: null });
        return;
      case "session.execution.succeeded":
        return this.#finished(id, root, { type: "done", id: null });
      case "session.execution.failed":
        return this.#finished(id, root, { type: "failed", id: errorCode(data.error) });
      case "session.execution.interrupted":
        return this.#finished(id, root, { type: "interrupted", id: null });
      case "session.deleted":
      case "session.archived":
        if (own) {
          for (const [request, wait] of [...this.#waits])
            if (wait.root === root) this.#waits.delete(request);
        }
        this.#finished(id, root, { type: "ended", id: null });
        this.#infos.delete(id);
        return;
    }
  }

  #asked(from: string, root: string, type: Wait["type"], request: string | null): void {
    if (request === null) return;
    this.#waits.set(request, { type, from, root });
    this.#send(root, { type, id: request });
  }

  #answered(request: string | null): void {
    const wait = request === null ? undefined : this.#waits.get(request);
    if (request === null || !wait) return;
    this.#waits.delete(request);
    this.#send(wait.root, { type: "answered", id: request });
  }

  /** opencode reports no answer to the requests a finished turn leaves behind. */
  #finished(id: string, root: string, event: OpencodeEvent): void {
    for (const [request, wait] of [...this.#waits]) {
      if (wait.from !== id) continue;
      if (id === root) this.#waits.delete(request);
      else this.#answered(request);
    }
    if (id !== root) return;
    this.#running.delete(root);
    this.#throttled.delete(root);
    this.#sendTurn(root, event);
  }

  #renamed(id: string, title: string | null): void {
    const info = this.#infos.get(id);
    if (!info || title === null) return;
    info.title = title;
    if (info.parentID === null) this.#send(id, { type: "titled", id: null });
  }

  /** The hub drops all waits with a turn; those of background subagents go on. */
  #sendTurn(root: string, event: OpencodeEvent): void {
    this.#send(root, event);
    for (const wait of this.#waitsOf(root)) this.#send(root, wait);
  }

  #waitsOf(root: string): OpencodeEvent[] {
    return [...this.#waits]
      .filter(([, wait]) => wait.root === root)
      .map(([id, { type }]) => ({ type, id }));
  }

  #send(id: string, event: OpencodeEvent): void {
    this.#emit(this.#session(id), event);
  }

  #session(id: string): OpencodeItem["session"] {
    const info = this.#infos.get(id);
    return { id, cwd: info?.cwd ?? "", title: info?.title ?? null };
  }

  /** The main session a (sub)session belongs to. */
  async #rootOf(id: string, lookup: Lookup): Promise<string> {
    let current = id;
    for (let depth = 0; depth < MAX_DEPTH; depth++) {
      const parent = (await this.#info(current, lookup))?.parentID;
      if (!parent) return current;
      current = parent;
    }
    return current;
  }

  async #info(id: string, lookup: Lookup): Promise<SessionInfo | null> {
    const known = this.#infos.get(id);
    if (known) return known;
    const info = await lookup(id);
    if (info) this.#infos.set(id, { ...info });
    return info;
  }
}
