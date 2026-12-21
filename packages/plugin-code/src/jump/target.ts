import type { SessionView } from "@vibetribe/core";
import {
  DESKTOP_SESSION_ID as DESKTOP,
  DESKTOP_ENTRYPOINT,
  isDesktopId,
} from "@vibetribe/protocol";
import { opencodeWebUrl } from "../opencode-web";

/** Remote Control and remote session id (`session_…`, probes F and J2). */
const BRIDGE = "session_[0-9A-Za-z]{1,64}";
const BRIDGE_ID = new RegExp(`^${BRIDGE}$`);
const OPENCODE = "ses_[0-9A-Za-z]{1,64}";
const OPENCODE_ID = new RegExp(`^${OPENCODE}$`);
/** The only link forms that ever reach the OS (spec §9). */
const JUMP_URL = new RegExp(
  `^(?:claude://claude\\.ai/(?:epitaxy/${DESKTOP}|code/${BRIDGE})|opencode://session/${OPENCODE})$`,
);

/**
 * Spec §9: a Desktop session opens by its Desktop id (probe E), a Remote Control or remote
 * session by its bridge id (probe F). Anything else (e.g. a CLI session in a terminal) has no
 * target: null. An opencode session in WSL opens in opencode's web client when `opencodeWeb`, the
 * origin of that client, is set; on Windows it opens in opencode Desktop. `opencodeWeb` must be an
 * origin from `webOriginOf` or `opencodeWebOf`, never a raw setting.
 */
export function jumpUrlFor(v: SessionView, opencodeWeb: string | null = null): string | null {
  if (v.agent === "opencode") return opencodeUrl(v, opencodeWeb);
  if (
    v.entrypoint === DESKTOP_ENTRYPOINT &&
    v.hostSessionId !== null &&
    isDesktopId(v.hostSessionId)
  )
    return `claude://claude.ai/epitaxy/${v.hostSessionId}`;
  if (v.bridgeSessionId !== null && BRIDGE_ID.test(v.bridgeSessionId))
    return `claude://claude.ai/code/${v.bridgeSessionId}`;
  return null;
}

/** opencode Desktop opens its own machine's sessions; it does not reach a server inside WSL. */
function opencodeUrl(v: SessionView, opencodeWeb: string | null): string | null {
  const { sessionId } = v.key;
  if (!OPENCODE_ID.test(sessionId)) return null;
  if (v.hostKind !== "wsl") return `opencode://session/${sessionId}`;
  return opencodeWeb === null ? null : opencodeWebUrl(opencodeWeb, sessionId);
}

/** Strict check right before a link is handed to the OS. */
export const isJumpUrl = (url: string): boolean => JUMP_URL.test(url);
