# 0013: GitLab pipelines as an opt-in source in the hub

- Status: accepted (2026-12-05), superseded in part by 0020; extends 0001, 0003 and 0006

## Context
- The user wants to see the state of their GitLab pipelines at a glance and jump to the problem with one press, like the Claude live key (spec `2026-12-05-gitlab-pipelines-design.md`).
- The hub runs inside the plugin process on `127.0.0.1`. It has no public address, so GitLab cannot call it.
- VibeTribe is a Claude Code plugin. A source that talks to a third-party server with a personal token must not change what the Claude keys do, and must not run at all for users who never asked for it.

## Decision
- **Polling, not webhooks:** a `GitlabPoller` in the hub asks the REST API v4 every 30 s while a pipeline runs and every 3 min otherwise, like `UsagePoller` and `RemotePoller` (ports for network, file and clock). A pass has a 20 s limit, a call 10 s, at most 4 calls run at once. 429 honours `Retry-After`; 429 and 5xx double the pause up to 10 min.
- **Opt-in:** one switch "GitLab pipelines" in the Property Inspector of every VibeTribe action, off by default. Off means the source is not registered: no poller, no request, no token read, no `CI` row, Claude tiles unchanged. "Remove token" switches it off as well.
- **Separate from Claude health:** the `CI` row of the status key never feeds `homeHealth()` or `statusAlert()`. Trouble with GitLab shows only on the CI row and on the pipeline live key, which has its own frame.
- **A token per origin:** a personal access token with the scope `read_api`, encrypted with Windows DPAPI (`CurrentUser`) through `powershell.exe` over stdin/stdout, in `%USERPROFILE%\.vibetribe\gitlab-token`. The encrypted blob holds the token and the origin it was entered for; another origin discards it. There is no plaintext fallback. Requests go with `Authorization: Bearer`, `redirect: "error"`, only to the stored `https` origin.
- **Own opener:** pressing a pipeline key opens only `https` URLs whose origin is the configured one; `openWebPage` keeps its two fixed addresses.
- **Own state:** units (project, ref, source) and seen marks live in `%APPDATA%\vibetribe\pipelines.json`, separate from the session store, so a broken main branch survives a restart.
- **Settings copy:** the switch, address and projects live in Stream Deck's global settings, which lost them once across a Windows restart (December 2026). The plugin keeps a copy in `%APPDATA%\vibetribe\gitlab-settings.json` (never the token). When Stream Deck delivers settings without a GitLab part, the copy is applied and written back, with one log line; turning GitLab off updates the copy too.
- **Drift:** `pnpm drift` has a GitLab check (`/user`, the pipelines list and the failed-jobs list of the first project, counts only), but it always reports `gitlab: skipped: settings not readable`: Stream Deck keeps global settings in its own store, which cannot be read from outside the plugin. Known gap: the hub's hourly in-process drift check does not cover GitLab, so a changed GitLab API shows only as errors on the pipeline keys and the CI row.

## Alternatives
- **Webhooks:** need a public address or a tunnel for a plugin on a desk machine. Rejected.
- **A second plugin from the same monorepo:** cleaner separation, but a second hub, port, settings and install. Rejected by the user; one hub (0001, 0005).
- **Mixing pipelines into the Claude inbox and live key:** would make Claude keys react to GitLab. Rejected (anti-goal in the spec).
- **Token in the Stream Deck settings or a plain file:** readable by any process of the user and visible in backups. Rejected; DPAPI or nothing.
- **A general CI abstraction (GitHub Actions and others):** work on spec without a need. Rejected.

## Consequences
- VibeTribe is wider than "Claude plugin"; the store description and the README say GitLab is optional and off.
- Data can be up to 30 s old while something runs and 3 min otherwise; a press refreshes the unit it belongs to.
- A GitLab server with a company certificate does not work: Stream Deck's Node.js ignores the Windows certificate store. Documented, not solved.
- `read_api` was enough on a live GitLab server on 2026-12-05 (user, token expiry, pipelines, merge requests); older self-managed versions were not tried, and the README says what to do if a token is refused.
- Pipeline lists name a tag pipeline's ref without `refs/tags/`, like a branch. A missed branch check therefore asks for a tag of that name before it ends an own unit; a found tag is remembered and the unit goes by time alone.
- While two or more Claude sessions breathe, the frame budget goes to Claude keys first, so pipeline keys can pause updating for a moment.
