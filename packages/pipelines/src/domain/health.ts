/** GitLab's health as the pipeline live key shows it. */
export type PipelineHealth = "ok" | "stale" | "missing";

/** The last good pass (or answer) and the last error, of the GitLab source or of one project. */
export interface SourceRecord {
  lastAt: number | null;
  error: string | null;
}

/**
 * A certificate the runtime does not trust (spec §10: a company certificate on a self-hosted
 * server; Stream Deck's Node does not read the Windows certificate store). Fixed words only.
 */
export const GITLAB_TLS_ERROR = "TLS error";
/** Source error after a 401/403 on `/user`: the pipeline keys ask for a new token. */
export const GITLAB_TOKEN_REJECTED = "token rejected";

/** After this long without a good pass the GitLab data counts as old ("As of", stale). */
export const GITLAB_STALE_MS = 5 * 60_000;
/** A token that runs out within this time is a warning (spec §10). */
const GITLAB_TOKEN_WARN_MS = 7 * 86_400_000;

/** The part of GitLab's view health reads; null while GitLab is off. */
interface TokenView {
  tokenExpiresAt: number | null;
}

interface HealthView extends TokenView {
  projects: readonly SourceRecord[];
}

const isOld = (r: SourceRecord, now: number): boolean =>
  r.lastAt === null ? r.error !== null : now - r.lastAt > GITLAB_STALE_MS;

/** GitLab rejected the token: the pipeline keys ask for a new one. */
export function gitlabNeedsToken(
  view: TokenView | null,
  record: SourceRecord | undefined,
): boolean {
  return view !== null && record?.error === GITLAB_TOKEN_REJECTED;
}

/**
 * GitLab's own health, from its source record and the token only (spec §10): down while the token
 * is rejected, or the server's certificate is not trusted ("TLS error"); stale while the
 * last good pass, or one project's last good answer, is older than 5 min (or never came and a call
 * failed) or the token runs out within 7 days; ok otherwise. A failed pass alone is not enough: the
 * data stays and is only stale once it is old. Null while GitLab is off.
 */
export function gitlabHealth(
  view: HealthView | null,
  record: SourceRecord | undefined,
  now: number,
): PipelineHealth | null {
  if (view === null) return null;
  const error = record?.error;
  if (error === GITLAB_TOKEN_REJECTED || error === GITLAB_TLS_ERROR) return "missing";
  // before the first pass the projects' times are remembered ones, and nothing has failed yet
  const asked = record !== undefined && (record.lastAt !== null || record.error !== null);
  const old = asked && (isOld(record, now) || view.projects.some((p) => isOld(p, now)));
  const expiring = view.tokenExpiresAt !== null && view.tokenExpiresAt - now < GITLAB_TOKEN_WARN_MS;
  return old || expiring ? "stale" : "ok";
}
