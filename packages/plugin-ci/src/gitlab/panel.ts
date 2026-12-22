import { GITLAB_TOKEN_REJECTED, type PipelinesState, type ProjectInfo } from "@vibetribe/pipelines";
import type { GitlabSettings } from "./settings";

/** Projects beyond this are refused when added (the poller ignores them anyway). */
export const GITLAB_PANEL_MAX_PROJECTS = 20;

/** What the property inspector asks for (inside `{gitlab: …}`). */
export type GitlabRequest =
  | { type: "refresh" }
  /** `origin`: the address the user saw while entering it; null (an older page) is refused. */
  | { type: "token"; token: string; origin: string | null }
  | { type: "remove-token" }
  | { type: "add-project"; path: string }
  | { type: "remove-project"; id: number };

/**
 * What the property inspector shows. Never the token, nor any part of it. A type alias, not an
 * interface: the SDK sends only JSON-shaped values.
 */
export type GitlabPanelView = {
  origin: string;
  token: "none" | "ok" | "rejected" | "not_saved";
  user: string | null;
  tokenExpiresAt: number | null;
  projects: { id: number; name: string; defaultBranch: string; error: string | null }[];
  message: { ok: boolean; text: string } | null;
  /** The GitLab source's error, fixed words such as "TLS error" (never a URL or token). */
  error: string | null;
};

export function panelView(o: {
  settings: GitlabSettings | null;
  state: PipelinesState;
  hasToken: boolean;
  notSaved: boolean;
  known: ReadonlyMap<number, ProjectInfo>;
  message: GitlabPanelView["message"];
}): GitlabPanelView {
  const { view } = o.state;
  const error = o.state.record.error;
  let token: GitlabPanelView["token"] = "none";
  if (o.notSaved) token = "not_saved";
  else if (o.hasToken) token = error === GITLAB_TOKEN_REJECTED ? "rejected" : "ok";
  return {
    origin: o.settings?.origin ?? "",
    token,
    user: view?.user ?? null,
    tokenExpiresAt: view?.tokenExpiresAt ?? null,
    projects: (o.settings?.projects ?? []).map((id) => {
      const known = o.known.get(id);
      const seen = view?.projects.find((p) => p.id === id);
      return {
        id,
        name: known?.name ?? seen?.name ?? String(id),
        defaultBranch: known?.defaultBranch ?? seen?.defaultBranch ?? "",
        error: seen?.error ?? null,
      };
    }),
    message: o.message,
    error,
  };
}

/** Why a project cannot be added yet (`count` is null before the settings are read); fixed words. */
export function addRefusal(path: string, count: number | null, hasToken: boolean): string | null {
  if (count === null || !hasToken) return "Set a token first";
  if (path === "") return "Enter a project";
  if (count >= GITLAB_PANEL_MAX_PROJECTS) return `At most ${GITLAB_PANEL_MAX_PROJECTS} projects`;
  return null;
}

/** The message for a project GitLab did not give us; fixed words only. */
export function projectFailure(kind: string): string {
  switch (kind) {
    case "not_found":
      return "Project not found";
    case "unauthorized":
      return "No access";
    case "rate_limited":
      return "GitLab busy, try again later";
    default:
      return "GitLab not reachable";
  }
}
