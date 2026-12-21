# VibeTribe: guide for AI agents

VibeTribe is two Stream Deck MK.2 plugins from one repo, split by job (ADR 0020):

- **VibeTribe Code** (`packages/plugin-code`, `dev.h2k.vibetribe`) shows all of a developer's Claude Code and opencode sessions (Windows, WSL, Claude Desktop, Remote Control): who needs attention, since when, and one press opens the session. It also shows the 5-hour and weekly limits and extra usage. opencode sessions come from a plugin that setup puts into opencode (ADR 0015).
- **VibeTribe CI** (`packages/plugin-ci`, `dev.h2k.vibetribe-ci`) shows what is red or waiting in GitLab pipelines, and one press opens the problem. It runs without the hub.

- Binding specs (German): `docs/superpowers/specs/2026-10-10-vibetribe-design.md` (Code), `docs/superpowers/specs/2026-12-05-gitlab-pipelines-design.md` (CI behaviour), `docs/superpowers/specs/2026-12-18-plugin-split-design.md` (the split)
- Decisions: `docs/adr/`
- All commands and debugging: `docs/development.md`
- Pitfalls by area: `.claude/rules/` (Claude Code loads each file when you touch matching paths; other agents read the one for their area)

Product text, code, comments, commits, ADRs and agent guides are English.

## Hard rules

- Never print, log or commit OAuth tokens or credential contents. Probes print only structure and status fields, never titles, ids or content.
- Never read conversation content (transcripts, prompts).
- Ask the machine's owner before changing their real setup: hook setup, `pnpm plugin:deploy`, `pnpm profile:layout … --write`, starting `hub.mjs`, restarting their Stream Deck app. Reading what a task needs doesn't require asking; `pnpm drift` and `pnpm drift ci` are always fine.
- Model calls exist only in `pnpm e2e:live --spend-tokens`, on the owner's explicit request. Never in tests, CI, the hub or the plugin.
- Tests never touch ports 43710, 37710, 31710 or 25710, the real `%APPDATA%\Elgato`, `%APPDATA%\vibetribe`, `%USERPROFILE%\.vibetribe`, `~/.vibetribe`, `~/Library/Application Support/*` (Stream Deck, `vibetribe`, Claude), Claude Desktop folders, `~/.claude`, the keychain, the network or a model. They never run `/usr/bin/security`, `/usr/bin/osascript`, `/usr/bin/open` or `/bin/ps`; Mac adapters get fakes.
- The raw Elgato device image (`assets-local/`) never enters git.

## Environment

The repo lives in Linux or WSL, the plugin runs on Windows; or the repo lives natively on a Mac and the plugin runs there (`corepack pnpm`, see `docs/development.md`). With WSL, run pnpm, node and git in the Linux environment, never from Windows against a `\\wsl.localhost` path (exceptions are marked in `docs/development.md`); on a Mac run them natively. Machine-specific notes belong in a git-ignored `CLAUDE.local.md`.

## Commands

- `pnpm exec biome check --write .`, then `pnpm check`: must be green before every commit. `CI=true pnpm check` matches GitHub Actions.
- `CI= pnpm test …` writes new file snapshots; commit them.
- `pnpm tiles:measure`: required after any change to a tile, a word or a font size (skill `tile-check`).
- `pnpm plugin:headless`: hub and deck of Code without a Stream Deck.
- `pnpm plugin:build [code|ci]`, `pnpm plugin:pack [code|ci]`: build and package one plugin (Code without an argument).

## Architecture (spec §3.1, not negotiable)

- Ports and adapters. `packages/core` is the domain: no I/O, no `Date.now()` (time is a parameter), no runtime dependencies, nothing about Stream Deck, HTTP or files.
- Packages: `core` (session domain), `protocol`, `reporter`, `hub`, `infra` (Node helpers for files, logs, processes, validation), `deck` (frame scheduler, breath, key bookkeeping, device table, SDK surface and settings port; entries `.` and `./profile`, the latter for build scripts only), `pipelines` (GitLab adapter and pure pipeline domain), `render` (entries `.` shared, `./png`, `./raster`, `./sessions`, `./pipelines`), `plugin-code` (Code composition root), `plugin-ci` (CI composition root). `test/boundaries.test.ts` enforces the directions.
- Dependencies point inward only: `plugin-code → hub, render, deck, infra, protocol, core`, and `reporter` only through `@vibetribe/reporter/setup` (ADR 0011); `plugin-ci → pipelines, render, deck, infra`; `hub → core, protocol, infra`; `reporter → protocol` (otherwise the reporter stands alone); `deck → infra`; `pipelines → infra`; `render → core`, from `./sessions` only. `core`, `protocol` and `infra` depend on nothing. The two plugins never import each other; their `src` imports `render` only through the shared entry and its own family (`./sessions` or `./pipelines`), and `render/png`, `render/raster` and `deck/profile` only in scripts and tests; `render/sessions` and `render/pipelines` never import each other, and the shared entry imports neither. The event format and the port file are the only shared contracts between reporter and hub (`packages/protocol`).
- Anything external sits behind a narrow interface defined by its user. One composition root wires by constructor injection. No singletons, no DI framework, no inheritance for reuse.
- Validate external input at the adapter and translate it to types. Adapters don't throw into `core`; failures become health state and a log line.
- TypeScript strict, `verbatimModuleSyntax` (`import type`), no `enum`s, no parameter properties, private fields as `#field`.
- Contracts that callers must follow are doc comments at the code.

## How we work

- SOLID, KISS, YAGNI: no frameworks where the standard library is enough, no speculative extension points, no needless duplication. A new dependency needs its reason in the commit.
- TDD for every behaviour change: write the test, watch it fail, implement, watch it pass.
- One responsibility per file, at most 300 lines in `src`; for tests and scripts that is a guideline.
- No comments by default: agents read the code. Only context an agent can't derive from code and tests and would get wrong without it: a contract callers must follow, an external rule (Stream Deck, GitLab, Claude), a measured value, a rejected alternative. One sentence. Remove other comments only where you edit.
- No plan, ruling or task references in code, comments or test titles.
- Conventional Commits (`feat(core): …`, `fix(render): …`, `test: …`, `docs: …`, `ci: …`, `chore: …`).
- New features: spec first, then a plan, both reviewed by the strongest model before execution.
- Architecture decisions become an ADR in `docs/adr/` (short MADR, numbered, content never rewritten).

## Agents and skills

| Task | Use |
|---|---|
| Implement a task or change in `packages/` | agent `vibetribe-dev` |
| Review the diff of a task or branch | agent `vibetribe-reviewer` |
| Changed a tile, tile text, font size or word | skill `tile-check` |

Skills are plain files in `.claude/skills/`, not symlinks: the Windows `claude` can't resolve Linux symlinks over `\\wsl.localhost`.

## Code review rules

A review checks in this order and backs every finding with `file:line`:

1. **Spec:** does the diff meet the requirement, nothing missing, nothing extra?
2. **Architecture:** rules above kept (core without I/O, dependencies inward, one responsibility, nothing speculative)?
3. **Tests:** real behaviour? Would the test fail without the line under test? Edge cases covered (clock jumps, duplicates, order, empty or invalid input, boundaries)?
4. **Tiles:** `pnpm tiles:measure` green, minimum font 18 px, no filters or web fonts or external resources, all text escaped.
5. **Fail-open:** nothing can block or slow Claude Code (reporter always exits 0, no stdout in hooks, short timeouts).
6. **Contracts:** documented at the code where callers must follow an order or invariant.

Severity: Critical (wrong result, crash, data loss, security), Important (missed requirement, fragile behaviour, a test that proves nothing, maintainability damage), Minor (polish, broader tests).
