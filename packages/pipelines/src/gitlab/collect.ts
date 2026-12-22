import type { GitlabClient } from "./api";
import { type Pass, safeMessage } from "./pass";
import type { PipelineStore } from "./store";
import type { GitlabResult, PipelineInfo, ProjectInfo } from "./types";

/** Own pipelines are listed with `updated_after = now − this`. */
export const OWN_WINDOW_MS = 86_400_000;

/** Error of a configured project that GitLab does not know (the pipeline key shows it). */
export const GITLAB_NOT_FOUND = "Not found";
export const NO_ACCESS = "No access";

/**
 * List items name no user (only `GET /projects/:id/pipelines/:id` does); the `username=` query
 * already filtered them, so every item of the own list is the user's.
 */
export const asOwn = (list: PipelineInfo[], me: string): PipelineInfo[] =>
  list.map((p) => ({ ...p, username: me }));

/** The error a project shows for a failed call, or null for a call that went through. */
export function projectError(r: GitlabResult<unknown>): string | null {
  switch (r.kind) {
    case "ok":
      return null;
    case "not_found":
      return GITLAB_NOT_FOUND;
    case "unauthorized":
      return NO_ACCESS;
    case "rate_limited":
      return "rate limited";
    case "error":
      return safeMessage(r.message);
  }
}

/** A project whose lookup answered 404 or no access is looked up again at most this often. */
const PROJECT_RETRY_MS = 600_000;

/** A configured project: resolved once, or its lookup refused (404, no access) at `askedAt`, or still pending. */
export type ProjectSlot =
  | { cfg: number; kind: "resolved"; info: ProjectInfo; error: string | null }
  | { cfg: number; kind: "failed"; error: string; askedAt: number }
  | { cfg: number; kind: "pending"; error: string | null };

/** Projects whose remembered running pipelines say nothing: they get no news, however fast the pace. */
export const withoutNews = (slots: ProjectSlot[]): ReadonlySet<number> =>
  new Set(
    slots
      .filter((s) => s.kind !== "resolved" || s.error === GITLAB_NOT_FOUND || s.error === NO_ACCESS)
      .map((s) => s.cfg),
  );

export interface ProjectView {
  id: number;
  name: string;
  /** once GitLab has named the project */
  defaultBranch?: string;
  error: string | null;
  /** ms epoch of the last answer without an error; null when there was none */
  lastAt: number | null;
}

export function projectView(s: ProjectSlot, store: PipelineStore | null): ProjectView {
  const { cfg: id, error } = s;
  const lastAt = store?.answeredAt(id) ?? null;
  if (s.kind !== "resolved") return { id, name: String(id), error, lastAt };
  const { name, defaultBranch } = s.info;
  return { id, name, defaultBranch, error, lastAt };
}

/** One line per change, not per pass: counts only. */
function logChanges(before: boolean[], slots: ProjectSlot[], log: (l: string) => void): void {
  const failing = slots.filter((s, i) => s.error !== null && !before[i]).length;
  const answering = slots.filter((s, i) => s.error === null && before[i]).length;
  if (failing > 0) log(`gitlab: projects started failing: ${failing}`);
  if (answering > 0) log(`gitlab: projects answering again: ${answering}`);
}

export interface PassContext {
  client: GitlabClient;
  slots: ProjectSlot[];
  store: PipelineStore;
  pass: Pass;
  log: (l: string) => void;
}

/**
 * Asks GitLab for everything one pass needs and ingests the answers into the store. True when at
 * least one project answered.
 */
export async function collectPass(
  { client, slots, store, pass, log }: PassContext,
  me: string,
  now: number,
): Promise<boolean> {
  const wasFailing = slots.map((s) => s.error !== null);
  await resolveProjects(client, slots, store, pass, now);
  const key = (projectId: number, pipelineId: number) => `${projectId}:${pipelineId}`;
  // pipelines some list of this pass answered for
  const listed = new Set<string>();
  const ingest = (projectId: number, list: PipelineInfo[]) => {
    for (const p of list) listed.add(key(p.projectId, p.id));
    store.ingest(projectId, list, { me, now });
  };

  // projects whose own request (the main pipeline list) went through in this pass
  const reachable = new Set<number>();
  // projects whose list of own pipelines went through
  const ownListed = new Set<number>();
  const resolved = slots.flatMap((s) => (s.kind === "resolved" ? [s] : []));
  const isResolved = (r: { projectId: number }) => resolved.some((s) => s.cfg === r.projectId);
  await Promise.all(
    resolved.map(async (slot) => {
      const { id, defaultBranch } = slot.info;
      const main = async () => {
        const r = await pass.run(() => client.pipelines(id, { ref: defaultBranch, perPage: 5 }));
        if (r?.kind !== "ok") return r;
        reachable.add(id);
        ingest(id, r.value);
        // a busy branch can push the repair out of the latest five; the newest success of
        // the branch may belong to the other unit, so each red unit asks for its own sources
        const sources = new Set(
          store
            .views(now)
            .filter((v) => v.projectId === id && v.main && v.state === "failed")
            .flatMap((v) => (v.schedule ? ["schedule"] : ["push", "web"])),
        );
        await Promise.all(
          [...sources].map(async (source) => {
            const s = await pass.run(() =>
              client.pipelines(id, {
                ref: defaultBranch,
                status: "success",
                source,
                perPage: 1,
              }),
            );
            if (s?.kind === "ok") ingest(id, s.value);
          }),
        );
        return r;
      };
      const own = async () => {
        const r = await pass.run(() =>
          client.pipelines(id, {
            username: me,
            updatedAfter: now - OWN_WINDOW_MS,
            perPage: 20,
          }),
        );
        if (r?.kind === "ok") {
          ownListed.add(id);
          ingest(id, asOwn(r.value, me));
        }
        return r;
      };
      const [mainList, ownList] = await Promise.all([main(), own()]);
      if (mainList !== null) {
        slot.error = projectError(mainList) ?? (ownList && projectError(ownList));
        if (slot.error === null) store.noteAnswer(id, now);
      }
    }),
  );
  logChanges(wasFailing, slots, log);

  // remembered reds may be outside every list, and so may a running pipeline of a busy branch
  const reds = store.redsToRefresh().filter(isResolved);
  const redKeys = new Set(reds.map((r) => key(r.projectId, r.pipelineId)));
  const running = store.runningToRefresh().filter((r) => {
    if (!isResolved(r)) return false;
    const k = key(r.projectId, r.pipelineId);
    return !listed.has(k) && !redKeys.has(k);
  });
  await Promise.all(
    [...reds, ...running].map(async ({ projectId, pipelineId }) => {
      const r = await pass.run(() => client.pipeline(projectId, pipelineId));
      if (r?.kind === "ok") ingest(projectId, [r.value]);
      if (r?.kind !== "not_found" || listed.has(key(projectId, pipelineId))) return;
      // a token that lost the project gets a 404 too
      if (reachable.has(projectId)) store.dropPipeline(projectId, pipelineId);
    }),
  );

  let leftOpen = 0;
  const checks = store.checksDue(now).filter(isResolved);
  await Promise.all(
    checks.map(async (c) => {
      const r = await pass.run(() =>
        c.branch !== null
          ? client.branchExists(c.projectId, c.branch)
          : client.mergeRequestOpen(c.projectId, c.mr as number),
      );
      if (r?.kind !== "ok") return;
      store.noteChecked(c.unitId, now);
      if (r.value) return;
      // a 404 also comes back when the token lost the project: end only if the project answered
      if (!reachable.has(c.projectId)) {
        leftOpen++;
        return;
      }
      if (c.branch === null) {
        store.endUnit(c.unitId);
        return;
      }
      // lists name a tag pipeline's ref like a branch: a release tag is no deleted branch
      const branch = c.branch;
      const t = await pass.run(() => client.tagExists(c.projectId, branch));
      if (t?.kind !== "ok") leftOpen++;
      else if (t.value) store.markTag(c.unitId);
      else store.endUnit(c.unitId);
    }),
  );
  if (leftOpen > 0) {
    log(`gitlab: ${leftOpen} end checks left open, project not reachable`);
  }

  store.prune(now, ownListed);
  return reachable.size > 0;
}

/** Resolves configured projects once; 404 and no access are asked again later, other failures in the next pass. */
async function resolveProjects(
  client: GitlabClient,
  slots: ProjectSlot[],
  store: PipelineStore,
  pass: Pass,
  now: number,
): Promise<void> {
  const due = slots.filter(
    (s) =>
      s.kind === "pending" ||
      // the clock was set back
      (s.kind === "failed" && (now < s.askedAt || now - s.askedAt >= PROJECT_RETRY_MS)),
  );
  if (due.length === 0) return;
  await Promise.all(
    due.map(async (slot) => {
      const r = await pass.run(() => client.project(slot.cfg));
      if (r === null) return;
      const i = slots.indexOf(slot);
      if (r.kind === "ok") {
        slots[i] = { cfg: slot.cfg, kind: "resolved", info: r.value, error: null };
        store.addProjects([r.value]);
      } else if (r.kind === "not_found" || r.kind === "unauthorized") {
        const error = projectError(r) as string;
        slots[i] = { cfg: slot.cfg, kind: "failed", error, askedAt: now };
      } else if (slot.kind === "failed") {
        slot.askedAt = now;
      } else {
        slot.error = projectError(r);
      }
    }),
  );
}
