import { INVALID_RESPONSE, networkErrorMessage, UNEXPECTED_RESPONSE } from "../oauth";
import type { GitlabResult, PipelineInfo, PipelineStatus, ProjectInfo } from "./types";

export interface GitlabClient {
  user(): Promise<GitlabResult<{ username: string; tokenExpiresAt: number | null }>>;
  project(idOrPath: number | string): Promise<GitlabResult<ProjectInfo>>;
  pipelines(
    projectId: number,
    q: {
      ref?: string;
      status?: "success";
      /** GitLab's `source` filter: one source per call */
      source?: string;
      username?: string;
      updatedAfter?: number;
      perPage: number;
    },
  ): Promise<GitlabResult<PipelineInfo[]>>;
  pipeline(projectId: number, id: number): Promise<GitlabResult<PipelineInfo>>;
  firstFailedJobUrl(projectId: number, pipelineId: number): Promise<GitlabResult<string | null>>;
  branchExists(projectId: number, branch: string): Promise<GitlabResult<boolean>>;
  /** Pipeline lists do not say whether a ref is a tag; a missed branch check asks this. */
  tagExists(projectId: number, tag: string): Promise<GitlabResult<boolean>>;
  mergeRequestOpen(projectId: number, iid: number): Promise<GitlabResult<boolean>>;
}

const STATUS: Record<string, PipelineStatus> = {
  failed: "failed",
  manual: "manual",
  running: "running",
  success: "success",
  canceled: "canceled",
  skipped: "canceled",
  pending: "running",
  created: "running",
  preparing: "running",
  waiting_for_resource: "running",
  scheduled: "running",
  canceling: "running",
  waiting_for_callback: "running",
};

/** GitLab's status in the deck's words; a status newer than this client counts as running. */
const statusOf = (v: string): PipelineStatus =>
  (Object.hasOwn(STATUS, v) ? STATUS[v] : undefined) ?? "running";

const bad = { kind: "error", message: UNEXPECTED_RESPONSE } as const;

/**
 * A certificate the runtime does not trust (spec §10: a company certificate on a self-hosted
 * server; Stream Deck's Node does not read the Windows certificate store). Fixed words only.
 */
export const GITLAB_TLS_ERROR = "TLS error";

const TLS_CODES: ReadonlySet<string> = new Set([
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "CERT_HAS_EXPIRED",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_GET_ISSUER_CERT",
  "INVALID_CA",
  "HOSTNAME_MISMATCH",
]);

/** The fixed message of a failed fetch: a certificate failure, a timeout or any other. */
function fetchErrorMessage(err: unknown): string {
  // undici rejects with TypeError("fetch failed") whose cause carries Node's TLS error code
  const cause = isRecord(err) ? err.cause : undefined;
  const code = isRecord(cause) ? cause.code : undefined;
  if (
    typeof code === "string" &&
    (TLS_CODES.has(code) || code.startsWith("CERT_") || code.startsWith("ERR_TLS"))
  ) {
    return GITLAB_TLS_ERROR;
  }
  return networkErrorMessage(err);
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function time(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? null : ms;
}

function mapPipeline(v: unknown): PipelineInfo | null {
  if (!isRecord(v)) return null;
  const status = typeof v.status === "string" ? statusOf(v.status) : undefined;
  const updatedAt = time(v.updated_at);
  if (
    typeof v.id !== "number" ||
    typeof v.project_id !== "number" ||
    typeof v.ref !== "string" ||
    typeof v.source !== "string" ||
    typeof v.web_url !== "string" ||
    !status ||
    updatedAt === null
  ) {
    return null;
  }
  return {
    id: v.id,
    projectId: v.project_id,
    ref: v.ref,
    status,
    source: v.source,
    webUrl: v.web_url,
    updatedAt,
    finishedAt: time(v.finished_at),
    username: isRecord(v.user) && typeof v.user.username === "string" ? v.user.username : null,
  };
}

function mapProject(v: unknown): ProjectInfo | null {
  if (
    !isRecord(v) ||
    typeof v.id !== "number" ||
    typeof v.name !== "string" ||
    typeof v.path_with_namespace !== "string" ||
    typeof v.default_branch !== "string"
  ) {
    return null;
  }
  return { id: v.id, name: v.name, path: v.path_with_namespace, defaultBranch: v.default_branch };
}

function retryAfterMs(header: string | null): number | null {
  if (header === null || !/^\d+$/.test(header.trim())) return null;
  return Number(header.trim()) * 1000;
}

/**
 * A REST v4 client for one https origin with one token: Bearer only, no redirects, 10 s per call.
 * Only fixed strings leave it as error messages.
 */
export function createGitlabClient(o: {
  origin: string;
  token: string;
  fetchImpl?: typeof fetch;
}): GitlabClient {
  const url = new URL(o.origin);
  if (url.protocol !== "https:") throw new Error("GitLab origin must be https");
  const base = `${url.origin}/api/v4`;
  const fetchImpl = o.fetchImpl ?? fetch;
  const seg = encodeURIComponent;

  async function get(path: string, query?: URLSearchParams): Promise<GitlabResult<unknown>> {
    const q = query?.toString();
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}${q ? `?${q}` : ""}`, {
        headers: { authorization: `Bearer ${o.token}` },
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      return { kind: "error", message: fetchErrorMessage(err) };
    }
    if (!res.ok) {
      // an unread body keeps the connection busy until it is collected
      await res.body?.cancel().catch(() => {});
      if (res.status === 401 || res.status === 403) return { kind: "unauthorized" };
      if (res.status === 404) return { kind: "not_found" };
      if (res.status === 429) {
        return { kind: "rate_limited", retryAfterMs: retryAfterMs(res.headers.get("retry-after")) };
      }
      return { kind: "error", message: `HTTP ${res.status}` };
    }
    try {
      return { kind: "ok", value: await res.json() };
    } catch {
      return { kind: "error", message: INVALID_RESPONSE };
    }
  }

  function mapped<T>(r: GitlabResult<unknown>, map: (v: unknown) => T | null): GitlabResult<T> {
    if (r.kind !== "ok") return r;
    const value = map(r.value);
    return value === null ? bad : { kind: "ok", value };
  }

  return {
    async user() {
      const me = mapped(await get("/user"), (v) =>
        isRecord(v) && typeof v.username === "string" ? v.username : null,
      );
      if (me.kind !== "ok") return me;
      // only `/user` judges the token; a failing expiry lookup just means no expiry warning
      const self = await get("/personal_access_tokens/self");
      const tokenExpiresAt =
        self.kind === "ok" && isRecord(self.value) ? time(self.value.expires_at) : null;
      return { kind: "ok", value: { username: me.value, tokenExpiresAt } };
    },

    async project(idOrPath) {
      return mapped(await get(`/projects/${seg(String(idOrPath))}`), mapProject);
    },

    async pipelines(projectId, q) {
      const query = new URLSearchParams();
      if (q.ref !== undefined) query.set("ref", q.ref);
      if (q.status !== undefined) query.set("status", q.status);
      if (q.source !== undefined) query.set("source", q.source);
      if (q.username !== undefined) query.set("username", q.username);
      if (q.updatedAfter !== undefined) {
        query.set("updated_after", new Date(q.updatedAfter).toISOString());
      }
      query.set("order_by", "id");
      query.set("sort", "desc");
      query.set("per_page", String(q.perPage));
      return mapped(await get(`/projects/${projectId}/pipelines`, query), (v) => {
        if (!Array.isArray(v)) return null;
        // one malformed entry is skipped; the others still count
        return v.map(mapPipeline).filter((p): p is PipelineInfo => p !== null);
      });
    },

    async pipeline(projectId, id) {
      return mapped(await get(`/projects/${projectId}/pipelines/${id}`), mapPipeline);
    },

    async firstFailedJobUrl(projectId, pipelineId) {
      const query = new URLSearchParams({ "scope[]": "failed" });
      // retried jobs are left out by default, so a job that failed and then passed is not listed
      const r = await get(`/projects/${projectId}/pipelines/${pipelineId}/jobs`, query);
      if (r.kind !== "ok") return r;
      if (!Array.isArray(r.value)) return bad;
      if (r.value.length === 0) return { kind: "ok", value: null };
      const jobs = r.value.flatMap((j) =>
        isRecord(j) && typeof j.id === "number" && typeof j.web_url === "string"
          ? [{ id: j.id, url: j.web_url, required: j.allow_failure !== true }]
          : [],
      );
      if (jobs.length === 0) return bad;
      // GitLab lists the newest job first; the first failure is the one with the lowest ID, and
      // a job allowed to fail did not fail the pipeline
      const earliest = (list: typeof jobs) =>
        list.reduce((a, b) => (b.id < a.id ? b : a), list[0] as (typeof jobs)[number]);
      const required = jobs.filter((j) => j.required);
      return { kind: "ok", value: earliest(required.length > 0 ? required : jobs).url };
    },

    async branchExists(projectId, branch) {
      const r = await get(`/projects/${projectId}/repository/branches/${seg(branch)}`);
      if (r.kind === "not_found") return { kind: "ok", value: false };
      return r.kind === "ok" ? { kind: "ok", value: true } : r;
    },

    async tagExists(projectId, tag) {
      const r = await get(`/projects/${projectId}/repository/tags/${seg(tag)}`);
      if (r.kind === "not_found") return { kind: "ok", value: false };
      return r.kind === "ok" ? { kind: "ok", value: true } : r;
    },

    async mergeRequestOpen(projectId, iid) {
      const r = await get(`/projects/${projectId}/merge_requests/${iid}`);
      if (r.kind === "not_found") return { kind: "ok", value: false };
      return mapped(r, (v) =>
        isRecord(v) && typeof v.state === "string" ? v.state === "opened" : null,
      );
    },
  };
}
