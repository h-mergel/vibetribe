import type { GitlabClient, GitlabResult, ProjectInfo } from "@vibetribe/pipelines";

/** Looks up a project the user entered as a numeric id or a path. Never rejects. */
export async function lookUpProject(
  client: (origin: string, token: string) => GitlabClient,
  origin: string,
  token: string,
  entered: string,
): Promise<GitlabResult<ProjectInfo>> {
  const idOrPath = /^[1-9][0-9]{0,15}$/.test(entered) ? Number(entered) : entered;
  try {
    return await client(origin, token).project(idOrPath);
  } catch {
    return { kind: "error", message: "failed" };
  }
}
