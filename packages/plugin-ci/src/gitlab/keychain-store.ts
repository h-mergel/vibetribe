import type { IsUnlocked, QuietExec } from "@vibetribe/infra";
import type { GitlabTokens } from "./tokens";

export const GITLAB_KEYCHAIN_SERVICE = "dev.h2k.vibetribe.gitlab";

const SECURITY = "/usr/bin/security";
const NOT_FOUND = "44";
const MAX_DELETES = 20;
const ORIGIN = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;
const TOKEN = /^[\x21-\x7e]{1,512}$/;
const QUOTES = /["'\\]/;

/** Only an origin that is its own URL origin and needs no quoting reaches `security`. */
function validOrigin(origin: string): boolean {
  try {
    return new URL(origin).origin === origin && ORIGIN.test(origin);
  } catch {
    return false;
  }
}

/** Printable ASCII without quotes or backslash: safe inside the double quotes of `security -i`. */
function validToken(token: string): boolean {
  return TOKEN.test(token) && !QUOTES.test(token);
}

/** Only short codes pass into the log, whatever an injected exec rejects with. */
function code(err: unknown): string {
  const msg = err instanceof Error ? err.message : "";
  return /^(?:\d{1,3}|timeout)$/.test(msg) ? msg : "error";
}

/**
 * The GitLab token in the macOS login keychain: one generic password of `GITLAB_KEYCHAIN_SERVICE`,
 * account = the GitLab origin. Every access is preceded by the lock check (a locked keychain makes
 * `security` show a password dialog); the token travels to `security -i` over stdin, never in argv.
 * Log lines are fixed words and exit codes: never the token or the origin.
 */
export class KeychainTokenStore implements GitlabTokens {
  readonly #isUnlocked: IsUnlocked;
  readonly #exec: QuietExec;
  readonly #log: (l: string) => void;

  constructor(o: { isUnlocked: IsUnlocked; exec: QuietExec; log: (l: string) => void }) {
    this.#isUnlocked = o.isUnlocked;
    this.#exec = o.exec;
    this.#log = o.log;
  }

  /** Replaces every item of the service with exactly one fresh item, then reads it back. */
  async save(origin: string, token: string): Promise<"saved" | "not_saved"> {
    if (!validOrigin(origin) || !validToken(token) || !(await this.#unlocked())) {
      this.#log("gitlab keychain: not saved");
      return "not_saved";
    }
    if (!(await this.#deleteAll())) {
      this.#log("gitlab keychain: not saved (old item not removed)");
      return "not_saved";
    }
    try {
      // no -U: a fresh item with a fresh access list
      await this.#exec(
        SECURITY,
        ["-i"],
        `add-generic-password -s ${GITLAB_KEYCHAIN_SERVICE} -a "${origin}" -w "${token}"\n`,
      );
    } catch (err) {
      this.#log(`gitlab keychain: not saved (${code(err)})`);
      await this.#cleanUp();
      return "not_saved";
    }
    if ((await this.load(origin).catch(() => null)) !== token) {
      this.#log("gitlab keychain: not saved (read back differs)");
      await this.#cleanUp();
      return "not_saved";
    }
    this.#log("gitlab keychain: saved");
    return "saved";
  }

  /**
   * The token stored for `origin`; null when there is none or `security` refuses it: asking again
   * could show the user a dialog each time. Rejects while the keychain is locked.
   */
  async load(origin: string): Promise<string | null> {
    if (!validOrigin(origin)) return null;
    if (!(await this.#unlocked())) throw new Error("keychain locked");
    return this.#find(origin);
  }

  /** Rejects while the keychain is locked or when an item may be left. */
  async clear(): Promise<void> {
    if (!(await this.#unlocked())) throw new Error("keychain locked");
    if (!(await this.#deleteAll())) throw new Error("not removed");
  }

  #unlocked(): Promise<boolean> {
    return this.#isUnlocked().then(
      (ok) => ok,
      () => false,
    );
  }

  async #find(origin: string): Promise<string | null> {
    let out: string;
    try {
      out = await this.#exec(SECURITY, [
        "find-generic-password",
        "-s",
        GITLAB_KEYCHAIN_SERVICE,
        "-a",
        origin,
        "-w",
      ]);
    } catch (err) {
      const c = code(err);
      if (c !== NOT_FOUND) this.#log(`gitlab keychain: not read (${c})`);
      return null;
    }
    const token = out.replace(/\n$/, "");
    return validToken(token) ? token : null;
  }

  /** Removes a failed save's leftovers, but only while the keychain is still unlocked. */
  async #cleanUp(): Promise<void> {
    if (await this.#unlocked()) await this.#deleteAll();
    else this.#log("gitlab keychain: not removed (locked)");
  }

  /** Deletes items of the service until none is left; false when one may still be there. */
  async #deleteAll(): Promise<boolean> {
    for (let i = 0; i < MAX_DELETES; i++) {
      try {
        await this.#exec(SECURITY, ["delete-generic-password", "-s", GITLAB_KEYCHAIN_SERVICE]);
      } catch (err) {
        return code(err) === NOT_FOUND;
      }
    }
    return false;
  }
}
