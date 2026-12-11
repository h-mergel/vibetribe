import { execFile } from "node:child_process";

export const KEYCHAIN_SERVICE = "Claude Code-credentials";
export const KEYCHAIN_CACHE_MS = 60_000;
export const KEYCHAIN_BACKOFF_MS = 300_000;
const EXEC_TIMEOUT_MS = 5_000;

/** Claude's login JSON from the keychain; rejects with only the exit code or `"timeout"`. */
export type ReadSecret = () => Promise<string>;
/** Whether the login keychain is unlocked; rejects on error or timeout. */
export type IsUnlocked = () => Promise<boolean>;
/** Runs `file`; `stdin`, when given, is written and then closed (a secret goes there, never in argv). */
export type QuietExec = (file: string, args: string[], stdin?: string) => Promise<string>;

/** `child_process.execFile` as `execQuiet` uses it. */
export type ExecQuietFile = (
  file: string,
  args: string[],
  options: { encoding: "utf8"; timeout: number; shell: false; windowsHide: true },
  callback: (err: Error | null, stdout: string, stderr: string) => void,
) => {
  stdin: { end(data?: string): void; on(event: "error", listener: () => void): unknown } | null;
};

/**
 * Runs a macOS tool without a shell, 5 s timeout, stdin closed at once (after writing `stdin`, if
 * given) so it can never wait for input. A rejection carries only the exit code or `"timeout"`, never the output.
 */
export const execQuiet =
  (run: ExecQuietFile = execFile): QuietExec =>
  (file, args, stdin) =>
    new Promise((resolve, reject) => {
      const options = {
        encoding: "utf8",
        timeout: EXEC_TIMEOUT_MS,
        shell: false,
        windowsHide: true,
      } as const;
      const child = run(file, args, options, (err, stdout) =>
        err ? reject(new Error(failureCode(err))) : resolve(stdout),
      );
      // a tool that exits before stdin closes makes it emit EPIPE; the exit code decides
      child.stdin?.on("error", () => {});
      child.stdin?.end(stdin);
    });

function failureCode(err: unknown): string {
  const e = err as { code?: unknown; killed?: unknown } | null;
  if (e?.killed === true || e?.code === "ETIMEDOUT") return "timeout";
  return typeof e?.code === "number" || typeof e?.code === "string" ? String(e.code) : "error";
}

/** `security -w` prints the item as text, or as hex when it isn't plain text. */
export function decodeSecret(out: string): string {
  const text = out.replace(/\r?\n$/, "");
  try {
    JSON.parse(text);
    return text;
  } catch {
    return /^(?:[0-9a-fA-F]{2})+$/.test(text) ? Buffer.from(text, "hex").toString("utf8") : text;
  }
}

/**
 * Reads Claude Code's item of `account` (a function is asked only when a read happens). Never call
 * it while the keychain is locked: macOS asks for the password.
 */
export function securityReader(
  account: string | (() => string),
  exec: QuietExec = execQuiet(),
): ReadSecret {
  return async () =>
    decodeSecret(
      await exec("/usr/bin/security", [
        "find-generic-password",
        "-s",
        KEYCHAIN_SERVICE,
        "-a",
        typeof account === "function" ? account() : account,
        "-w",
      ]),
    );
}

/** JXA: the default keychain's status, bit 1 set = unlocked. Never shows a dialog. */
export const KEYCHAIN_STATUS_SCRIPT = [
  "ObjC.import('Security');",
  "ObjC.bindFunction('SecKeychainCopyDefault', ['int', ['void **']]);",
  "ObjC.bindFunction('SecKeychainGetStatus', ['int', ['void *', 'unsigned int *']]);",
  "const kc = Ref(); const st = Ref();",
  "$.SecKeychainCopyDefault(kc) === 0 && $.SecKeychainGetStatus(kc[0], st) === 0 && (st[0] & 1) === 1 ? 'unlocked' : 'locked';",
].join("\n");

export function keychainStatus(exec: QuietExec = execQuiet()): IsUnlocked {
  return async () =>
    (
      await exec("/usr/bin/osascript", ["-l", "JavaScript", "-e", KEYCHAIN_STATUS_SCRIPT])
    ).trim() === "unlocked";
}

type LockState = "unlocked" | "locked" | "status unknown";

/**
 * Claude's login text from the keychain, read at most once per 60 s and one read at a time.
 * Every read is preceded by a lock check; locked or unknown means no read for 60 s, a failed read
 * means none for 5 min. Logs never contain the secret.
 */
export class KeychainCredentials {
  readonly #read: ReadSecret;
  readonly #isUnlocked: IsUnlocked;
  readonly #now: () => number;
  readonly #log: (line: string) => void;
  #cache: { text: string; at: number } | null = null;
  #inFlight: Promise<string | null> | null = null;
  #lockWaitUntil = 0;
  #backoffUntil = 0;
  #lock: LockState = "unlocked";

  constructor(o: {
    read: ReadSecret;
    isUnlocked: IsUnlocked;
    now: () => number;
    log: (line: string) => void;
  }) {
    this.#read = o.read;
    this.#isUnlocked = o.isUnlocked;
    this.#now = o.now;
    this.#log = o.log;
  }

  text(): Promise<string | null> {
    if (this.#inFlight) return this.#inFlight;
    const now = this.#now();
    if (this.#cache && now - this.#cache.at < KEYCHAIN_CACHE_MS)
      return Promise.resolve(this.#cache.text);
    if (now < this.#backoffUntil || now < this.#lockWaitUntil) return Promise.resolve(null);
    this.#inFlight = this.#fetch().finally(() => {
      this.#inFlight = null;
    });
    return this.#inFlight;
  }

  /**
   * Whether the keychain is unlocked right now, without reading the secret. Shares the 60 s wait
   * after a locked or unknown state with `text`. Start `claude` only when true: it reads the
   * keychain itself, and a locked one makes macOS ask for the password.
   */
  async unlocked(): Promise<boolean> {
    if (this.#now() < this.#lockWaitUntil) return false;
    return (await this.#checkLock()) === "unlocked";
  }

  /** Drops the cached text; the backoff and the wait after a locked keychain stay. */
  invalidate(): void {
    this.#cache = null;
  }

  async #fetch(): Promise<string | null> {
    this.#cache = null;
    if ((await this.#checkLock()) !== "unlocked") return null;
    try {
      const text = await this.#read();
      this.#cache = { text, at: this.#now() };
      return text;
    } catch (err) {
      this.#backoffUntil = this.#now() + KEYCHAIN_BACKOFF_MS;
      this.#log(`keychain: not read (${safeCode(err)})`);
      return null;
    }
  }

  /** Asks for the lock state, logs a change to locked/unknown and then waits 60 s before asking again. */
  async #checkLock(): Promise<LockState> {
    const lock = await this.#isUnlocked().then(
      (ok): LockState => (ok ? "unlocked" : "locked"),
      (): LockState => "status unknown",
    );
    if (lock !== this.#lock && lock !== "unlocked") this.#log(`keychain: ${lock}`);
    this.#lock = lock;
    if (lock !== "unlocked") this.#lockWaitUntil = this.#now() + KEYCHAIN_CACHE_MS;
    return lock;
  }
}

/** Only short codes pass into the log, whatever an injected reader rejects with. */
function safeCode(err: unknown): string {
  const msg = err instanceof Error ? err.message : "";
  return /^(?:\d{1,3}|timeout|E[A-Z]{2,15})$/.test(msg) ? msg : "error";
}
