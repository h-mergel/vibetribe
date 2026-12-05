/** The only line a refused GitLab page leaves in the log: never the address itself (spec §6). */
export const GITLAB_OPEN_REFUSED = "gitlab open refused: other host";

/**
 * Opens a GitLab page through the surface (the Stream Deck app's `openUrl`), but only an `https`
 * address without credentials whose origin is exactly `origin`, the configured GitLab origin
 * (`https://host[:port]`). The parsed address is what gets opened, so what was checked is what
 * goes out. True when handed over. `openWebPage` keeps its fixed allow-list; this is the separate
 * GitLab opener.
 */
export function openGitlabPage(
  surface: { openUrl(u: string): void },
  url: string,
  origin: string,
  log: (l: string) => void,
): boolean {
  let page: URL | null = null;
  try {
    page = new URL(url);
  } catch {
    // refused below
  }
  if (
    page === null ||
    page.protocol !== "https:" ||
    page.username !== "" ||
    page.password !== "" ||
    page.origin !== origin
  ) {
    log(GITLAB_OPEN_REFUSED);
    return false;
  }
  surface.openUrl(page.href);
  return true;
}
