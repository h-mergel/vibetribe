import type { GitlabClient } from "../gitlab/api";
import type { GitlabResult } from "../gitlab/types";
import { type CheckResult, changed, isShapeError, ok, skipped } from "./check";

/**
 * A failed request: a reply that no longer parses is drift, anything else (token, 429, network)
 * is not checkable now. Only the fixed words of the client's errors are shown.
 */
function failure(name: string, r: Exclude<GitlabResult<unknown>, { kind: "ok" }>): CheckResult {
  if (r.kind === "unauthorized") return skipped(name, "login rejected (401)");
  if (r.kind === "rate_limited") return skipped(name, "rate limited (429)");
  if (r.kind === "not_found") return skipped(name, "not found (404)");
  if (isShapeError(r.message))
    return changed(name, `${r.message}: the reply no longer has the expected shape`);
  return skipped(name, r.message);
}

/**
 * The three requests the pipelines source depends on: the account (`/user`), the pipelines list
 * and the failed-jobs list of the first project. Without a client GitLab is off and nothing is
 * requested. Details hold counts only, never names, ids or URLs.
 */
export async function checkGitlab(o: {
  client: GitlabClient | null;
  projectId: number | null;
}): Promise<CheckResult[]> {
  const { client, projectId } = o;
  if (client === null) return [skipped("gitlab", "off")];
  const results: CheckResult[] = [];
  const me = await client.user();
  results.push(
    me.kind === "ok"
      ? ok(
          "gitlab user",
          me.value.tokenExpiresAt === null ? "no token expiry" : "token expiry known",
        )
      : failure("gitlab user", me),
  );
  if (projectId === null) {
    return [
      ...results,
      skipped("gitlab pipelines", "no project"),
      skipped("gitlab jobs", "no project"),
    ];
  }
  const list = await client.pipelines(projectId, { perPage: 5 });
  if (list.kind !== "ok") {
    return [...results, failure("gitlab pipelines", list), skipped("gitlab jobs", "no pipeline")];
  }
  results.push(ok("gitlab pipelines", `entries: ${list.value.length}`));
  const first = list.value[0];
  if (first === undefined) {
    return [...results, skipped("gitlab jobs", "no pipeline to ask about")];
  }
  const job = await client.firstFailedJobUrl(projectId, first.id);
  results.push(
    job.kind === "ok" ? ok("gitlab jobs", "list readable") : failure("gitlab jobs", job),
  );
  return results;
}
