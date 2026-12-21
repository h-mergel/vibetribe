# 0020: Two plugins, split by job

- Status: accepted (2026-12-18); supersedes 0013 in part (the rejection of a second plugin and the GitLab source in the hub)

## Context
- One plugin held Claude Code sessions, opencode sessions and GitLab pipelines. It had lost its focus: the store listing, the inspector and the status key all mixed two jobs.
- GitLab was coupled to shared files: the hub carried a GitLab source, the scheduler a pipeline lane, the status key a CI row, the inspector a GitLab switch. Every change to one job touched the other.
- People want to add Stream Deck models (a fork adds the Stream Deck + with dials and touch strips), and those changes cut across the same files.

## Decision
- **Two plugins from one repo, split by job:** VibeTribe Code (`dev.h2k.vibetribe`, `packages/plugin-code`) answers "which of my coding agents needs me"; VibeTribe CI (`dev.h2k.vibetribe-ci`, `packages/plugin-ci`) answers "what is red or waiting in my pipelines". Each has its own manifest, profile, inspector, version and store listing; neither imports the other.
- **Providers are sources inside a plugin, never plugins:** Claude and opencode are sources of Code, GitLab is a source of CI, so one overview shows every provider of a job.
- **Shared libraries, one composition root per plugin:** `deck` (frame scheduler, breath, key bookkeeping, SDK surface, settings copy, device table), `render` (shared entry plus `./sessions` and `./pipelines`, which never import each other), `infra` (Node helpers), `pipelines` (GitLab adapter and pure pipeline domain). Only what both plugins use goes into a shared package. `test/boundaries.test.ts` enforces the directions.
- **Devices are a table in `deck`:** a model is a row of facts (SDK device type, profile model id, grid, control kinds), not a strategy. Each plugin keeps its own layout per device. Only the device table and the layouts know device types.
- **CI runs without the hub:** the poller runs in the CI plugin process with its own state holder and poll loop. No HTTP server, port, port file, reporter or hook setup. Polling rules, limits and token rules of 0013 stay.
- **Shared data folder, no shared file:** CI keeps the GitLab files where they were (`gitlab-token`, `pipelines.json`, `gitlab-settings.json`), so an existing setup moves over without new input. After the split only CI writes them.
- **Release order:** Code 2.0 without GitLab ships first, then CI. An older Code with GitLab next to CI would delete the shared token on "Remove token" or an address change, and both pollers would overwrite `pipelines.json`.

## Alternatives
- **CI on the hub:** CI starts its own hub with only the GitLab source. Less rework and the debug page comes for free, but CI carries port, HTTP and session logic, and the mix stays inside the hub. Rejected.
- **One package with two manifests:** the composition root picks by UUID. Cheapest, but the coupling stays complete and each plugin ships the other's code. Rejected.
- **One plugin per provider (Claude, opencode, GitLab, later GitHub):** splits a job across listings and profiles, so no key shows "who needs me" across all agents. Rejected.

## Consequences
- Two store listings, two installs and two versions; both point to the same repo and support page.
- The release order is a rule for every release while old Code versions with GitLab are in use.
- Users who never install CI keep an encrypted `read_api` token (file or keychain item) that nothing uses; the README says how to remove it.
- Each plugin has its own frame budget of 10 frames per second. With the CI live key on Code's profile, one device gets frames from both plugins.
- Keys that used Code's former pipeline actions show as unknown after the update; there is no migration.
- A keys-only model is a row in the device table plus a layout per plugin. Dials and touch strips need their own spec.
