import {
  type Health,
  type HubState,
  INGRESS_PORT_PREFIX,
  INGRESS_TOKEN_MESSAGE,
  REMOTE_SOURCE,
  SETUP_SOURCE,
} from "@vibetribe/hub";
import type { Platform } from "@vibetribe/infra";
import type { HomeTile, SourceHealth, StatusRow, StatusTile } from "@vibetribe/render/sessions";

interface StatusSource {
  source: string;
  matches: (name: string) => boolean;
}

const REMOTE_ROW: StatusSource = { source: "REM", matches: (n) => n === REMOTE_SOURCE };
const LIMITS_ROW: StatusSource = { source: "LIM", matches: (n) => n === "usage" };

/** The status rows on each platform. A Mac has no WSL; its own sessions are the MAC row. */
const CLAUDE_STATUS_SOURCES: Record<Platform, readonly StatusSource[]> = {
  windows: [
    { source: "WIN", matches: (n) => n === "sessions:win" },
    { source: "WSL", matches: (n) => n.startsWith("sessions:wsl:") },
    REMOTE_ROW,
    LIMITS_ROW,
  ],
  mac: [{ source: "MAC", matches: (n) => n === "sessions:mac" }, REMOTE_ROW, LIMITS_ROW],
};

function claudeRows(state: HubState, platform: Platform): StatusRow[] {
  return CLAUDE_STATUS_SOURCES[platform].map((s) => ({
    source: s.source,
    health: healthOf(state, s.matches),
  }));
}

const HEALTH_RANK: Record<Health, number> = { ok: 0, stale: 1, missing: 2 };

/**
 * Worst health among the sources of one kind. A kind without any configured source is `off`
 * (not configured, not an error); a configured source that is down stays `missing`.
 */
function healthOf(state: HubState, matches: (name: string) => boolean): SourceHealth {
  let worst: Health | null = null;
  for (const [name, h] of Object.entries(state.sources)) {
    if (!matches(name)) continue;
    if (worst === null || HEALTH_RANK[h.health] > HEALTH_RANK[worst]) worst = h.health;
  }
  return worst ?? "off";
}

/**
 * Short English alert for the status key (≤ 11 chars, handoff): the ingress first, then hooks
 * that are not set up; null when both are fine.
 */
export function statusAlert(state: HubState): string | null {
  const error = state.sources.ingress?.error;
  if (!error) {
    if (state.sources[SETUP_SOURCE]?.error) return "Setup";
    // LIM alone would only say "down"; this says why and what to do
    return state.limits.auth === "expired" ? "Sign in" : null;
  }
  if (error.startsWith(INGRESS_PORT_PREFIX)) return "Port in use";
  if (error.includes(INGRESS_TOKEN_MESSAGE)) return "No token";
  return "Error";
}

/** `expanded`: the comfortable tile lists all sources instead of only the faulty ones. */
export function statusTile(
  state: HubState,
  expanded = false,
  platform: Platform = "windows",
): StatusTile {
  return {
    kind: "status",
    rows: claudeRows(state, platform),
    alert: statusAlert(state),
    ...(expanded ? { expanded: true } : {}),
  };
}

/** The worst the status key would report; its alert counts as down. */
export function homeHealth(
  state: HubState,
  platform: Platform = "windows",
): NonNullable<HomeTile["health"]> {
  const rows = claudeRows(state, platform);
  if (statusAlert(state) || rows.some((r) => r.health === "missing")) return "missing";
  return rows.some((r) => r.health === "stale") ? "stale" : "ok";
}
