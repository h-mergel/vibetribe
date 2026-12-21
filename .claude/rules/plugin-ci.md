---
paths:
  - "packages/plugin-ci/**"
  - "packages/pipelines/**"
---

# VibeTribe CI and pipelines

`packages/pipelines` holds the pure pipeline domain (`src/domain/`: health and slots, no `node:` imports, no clock) and the GitLab adapter (`src/gitlab/`: API, poller, store, drift check) plus the in-process runtime (`src/runtime/`). `packages/plugin-ci` composes them with `deck` and `render/pipelines`; it has no hub, port, port file, reporter or hook setup, and it never imports anything from VibeTribe Code.

- The GitLab behaviour is in the spec `2026-12-05-gitlab-pipelines-design.md` and ADR 0013; where it runs is ADR 0020. Polling rules, limits and token rules are unchanged from there.
- The poll loop runs one pass at a time (`startPipelines`): an old pass never keeps using an old token and never overwrites its successor's file. Keep that when touching `packages/pipelines/src/runtime/`.
- `watchParent` must stay wired: without it an orphaned CI process keeps polling with the token.
- GitLab is on as soon as a token is saved; there is no switch. `GitlabSettings` keeps the field `enabled` so the copy's format stays; CI ignores it when reading and always writes `true`.
- The files are shared with older Code versions: `%USERPROFILE%\.vibetribe\gitlab-token` (DPAPI), `pipelines.json` and `gitlab-settings.json` in the VibeTribe data folder. Only CI writes them; don't move or rename them, or an existing setup stops moving over.
- On a Mac the token lives in the login keychain (`KeychainTokenStore`, service `dev.h2k.vibetribe.gitlab`, account = origin), written only through `security -i` over stdin and only after the lock check; the store is built lazily and runs nothing until used.
- `GitlabTokens.load` resolves null only for "no token" and rejects while it cannot be read (DPAPI timeout, locked keychain); `TokenReader` then tries again after 30 s, up to every 10 min. A `security` refusal on an unlocked keychain stays null, or each retry could show a dialog.
- Pipeline pages open only through `openGitlabPage` (`https`, exactly the configured origin); `openWebPage` keeps its fixed allow-list.
- At most two pipeline keys breathe (`MAX_BREATHING`, `packages/plugin-ci/src/deck/budget.ts`), or three red pipelines take the whole frame budget and the clocks stop.
- Format knowledge exists once: the drift check `packages/pipelines/src/gitlab/doctor.ts` (`pnpm drift ci`) calls the production parsers. To adapt a format, change the parser.
- Logs go to `ci.log` in fixed words: never the token, an address or a project. Code CI reaches in `deck` and `pipelines` logs `errorName(err)`, never `String(err)`.
