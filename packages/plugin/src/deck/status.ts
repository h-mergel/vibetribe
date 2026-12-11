import {
  GITLAB_NO_TOKEN,
  GITLAB_SOURCE,
  GITLAB_TLS_ERROR,
  GITLAB_TOKEN_REJECTED,
  type Health,
  type HubState,
  INGRESS_PORT_PREFIX,
  INGRESS_TOKEN_MESSAGE,
  type Platform,
  REMOTE_SOURCE,
  SETUP_SOURCE,
} from "@vibetribe/hub";
import type { HomeTile, SourceHealth, StatusRow, StatusTile } from "@vibetribe/render";

interface StatusSource {
  source: string;
  matches: (name: string) => boolean;
}

const REMOTE_ROW: StatusSource = { source: "REM", matches: (n) => n === REMOTE_SOURCE };
const LIMITS_ROW: StatusSource = { source: "LIM", matches: (n) => n === "usage" };

/**
 * The rows that make up Claude's health on each platform: the only ones `homeHealth` reads. A
 * Mac has no WSL; its own sessions are the MAC row.
 */
const CLAUDE_STATUS_SOURCES: Record<Platform, readonly StatusSource[]> = {
  windows: [
    { source: "WIN", matches: (n) => n === "sessions:win" },
    { source: "WSL", matches: (n) => n.startsWith("sessions:wsl:") },
    REMOTE_ROW,
    LIMITS_ROW,
  ],
  mac: [{ source: "MAC", matches: (n) => n === "sessions:mac" }, REMOTE_ROW, LIMITS_ROW],
};

/** The last row, shown only while GitLab is on; it never counts for Claude's health. */
const CI_STATUS_SOURCE: StatusSource = { source: "CI", matches: (n) => n === GITLAB_SOURCE };

/** After this long without a good pass the GitLab data counts as old ("As of", stale). */
export const GITLAB_STALE_MS = 5 * 60_000;
/** A token that runs out within this time is a warning (spec §10). */
const GITLAB_TOKEN_WARN_MS = 7 * 86_400_000;
const GITLAB_TOKEN_ERRORS: ReadonlySet<string> = new Set([GITLAB_NO_TOKEN, GITLAB_TOKEN_REJECTED]);

/** The token is missing or rejected: the pipeline keys ask for one. */
export function gitlabNeedsToken(state: HubState): boolean {
  const error = state.sources[GITLAB_SOURCE]?.error;
  return state.gitlab !== null && !!error && GITLAB_TOKEN_ERRORS.has(error);
}

/**
 * GitLab's own health, from its source record and the token only (spec §10): down while the token
 * is missing or rejected, or the server's certificate is not trusted ("TLS error"); stale while the last good pass is older than 5 min (or never came and
 * a call failed) or the token runs out within 7 days; ok otherwise. A failed pass alone is not
 * enough: the data stays and is only stale once it is old. Null while GitLab is off.
 */
export function gitlabHealth(state: HubState, now: number): Health | null {
  const view = state.gitlab;
  if (view === null) return null;
  const rec = Object.entries(state.sources).find(([n]) => CI_STATUS_SOURCE.matches(n))?.[1];
  if (rec?.error && (GITLAB_TOKEN_ERRORS.has(rec.error) || rec.error === GITLAB_TLS_ERROR))
    return "missing";
  const old =
    rec !== undefined &&
    (rec.lastAt === null ? rec.error !== null : now - rec.lastAt > GITLAB_STALE_MS);
  const expiring = view.tokenExpiresAt !== null && view.tokenExpiresAt - now < GITLAB_TOKEN_WARN_MS;
  return old || expiring ? "stale" : "ok";
}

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

/**
 * `expanded`: the comfortable tile lists all sources instead of only the faulty ones. The CI row
 * follows the platform's Claude rows only while GitLab is on.
 */
export function statusTile(
  state: HubState,
  expanded = false,
  platform: Platform = "windows",
): StatusTile {
  const ci = gitlabHealth(state, state.now);
  return {
    kind: "status",
    rows: [
      ...claudeRows(state, platform),
      ...(ci === null ? [] : [{ source: CI_STATUS_SOURCE.source, health: ci }]),
    ],
    alert: statusAlert(state),
    ...(expanded ? { expanded: true } : {}),
  };
}

/**
 * The worst the status key would report for Claude; its alert counts as down. The CI row never
 * counts (spec §4.4): GitLab trouble shows only on the CI row and the pipeline live key.
 */
export function homeHealth(
  state: HubState,
  platform: Platform = "windows",
): NonNullable<HomeTile["health"]> {
  const rows = claudeRows(state, platform);
  if (statusAlert(state) || rows.some((r) => r.health === "missing")) return "missing";
  return rows.some((r) => r.health === "stale") ? "stale" : "ok";
}
