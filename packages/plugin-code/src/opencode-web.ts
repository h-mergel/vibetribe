import type { GlobalSettingsLike } from "@vibetribe/deck";
import { isObj } from "@vibetribe/protocol";

/** The global setting holding the address of opencode's web client. */
export const OPENCODE_WEB_KEY = "opencodeWeb";

/** The only line a refused web page leaves in the log: never the address itself. */
export const OPENCODE_WEB_REFUSED = "opencode web open refused";

const SESSION_PATH = /^\/server\/[^/]+\/session\/(ses_[0-9A-Za-z]{1,64})$/;

/**
 * The `http` or `https` origin `value` names, or null. Only a bare origin is accepted (a trailing
 * slash is fine): no path, query, fragment or credentials.
 */
export function webOriginOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    // `new URL("http://h/?")` has an empty search; the raw text must not carry one either
    /[?#]/.test(value)
  ) {
    return null;
  }
  return url.origin;
}

/** The configured web client origin; missing or invalid is null (no web jump). */
export function opencodeWebOf(settings: unknown): string | null {
  return isObj(settings) ? webOriginOf(settings[OPENCODE_WEB_KEY]) : null;
}

/** The web client's own session path. `origin` must come from `webOriginOf`. */
export function opencodeWebUrl(origin: string, sessionId: string): string {
  const server = Buffer.from(origin, "utf8").toString("base64url");
  return `${origin}/server/${server}/session/${sessionId}`;
}

/** Routes links this module built to the web opener; not a security check (`openOpencodeWebPage` is). */
export const isWebJump = (url: string): boolean => /^https?:/.test(url);

/**
 * Opens an opencode web session page through the surface, but only exactly the link
 * `opencodeWebUrl(origin, id)` builds: same origin, no credentials, query or fragment, no extra
 * path. The parsed address is what gets opened. True when handed over.
 */
export function openOpencodeWebPage(
  surface: { openUrl(u: string): void },
  url: string,
  origin: string,
  log: (l: string) => void,
): boolean {
  let page: URL | null = null;
  try {
    page = new URL(url);
  } catch {
    // refused below
  }
  const id = page === null ? null : SESSION_PATH.exec(page.pathname)?.[1];
  if (
    page === null ||
    id === undefined ||
    id === null ||
    (page.protocol !== "http:" && page.protocol !== "https:") ||
    page.username !== "" ||
    page.password !== "" ||
    origin === "" ||
    page.origin !== origin ||
    page.search !== "" ||
    page.hash !== "" ||
    /[?#]/.test(url) ||
    page.pathname !== new URL(opencodeWebUrl(origin, id)).pathname
  ) {
    log(OPENCODE_WEB_REFUSED);
    return false;
  }
  surface.openUrl(page.href);
  return true;
}

/**
 * Follows the web client address like `followPreferPinned`: the saved global settings once (call
 * after connect), then every change. A failed read is logged and applies null (no web jump).
 */
export function followOpencodeWeb(
  sd: GlobalSettingsLike,
  apply: (origin: string | null) => void,
  log: (line: string) => void,
): void {
  sd.onDidReceiveGlobalSettings((ev) => apply(opencodeWebOf(ev.settings)));
  sd.getGlobalSettings().then(
    (settings) => apply(opencodeWebOf(settings)),
    (err) => {
      log(`global settings not read: ${String(err)}`);
      apply(null);
    },
  );
}
