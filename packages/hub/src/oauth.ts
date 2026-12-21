import { INVALID_RESPONSE, networkErrorMessage } from "@vibetribe/infra";

/** What a failed OAuth request means to its poller. */
export type OAuthFailure =
  | { kind: "unauthorized" }
  | { kind: "rate_limited" }
  | { kind: "error"; message: string };

/**
 * One GET to an undocumented api.anthropic.com endpoint with the CLI's OAuth token (probes K and
 * J2): no redirects, 10 s timeout, the body of a failed answer released at once.
 */
export async function getOAuthJson(
  url: string,
  token: string,
  version: string,
  extraHeaders: Record<string, string> = {},
  fetchImpl: typeof fetch = fetch,
): Promise<{ kind: "ok"; json: unknown } | OAuthFailure> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      headers: {
        authorization: `Bearer ${token}`,
        "anthropic-beta": "oauth-2025-04-20",
        ...extraHeaders,
        "user-agent": `claude-code/${version}`,
      },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    return { kind: "error", message: networkErrorMessage(err) };
  }
  if (!res.ok) {
    // an unread body keeps the connection busy until it is collected
    await res.body?.cancel().catch(() => {});
    if (res.status === 401) return { kind: "unauthorized" };
    if (res.status === 429) return { kind: "rate_limited" };
    return { kind: "error", message: `HTTP ${res.status}` };
  }
  try {
    return { kind: "ok", json: await res.json() };
  } catch {
    return { kind: "error", message: INVALID_RESPONSE };
  }
}
