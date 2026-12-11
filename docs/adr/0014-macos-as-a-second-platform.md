# 0014: macOS as a second platform

- Status: accepted (2026-12-06); extends 0001, 0003, 0011; replaces the Mac agent of plan 5

## Context
- The owner wants VibeTribe on a Mac with its own Stream Deck, and the Marketplace version should offer macOS, so people without Windows can use it (spec `2026-12-06-macos-design.md`).
- Until now the Mac was only planned as a sender (plan 5): a launchd agent that forwards Mac sessions over Tailscale to a hub on Windows. Its reporter therefore named its host `mac:<hostname>`, to tell several Macs apart on one Windows hub. Plan 5 was never built.
- Measured on a Mac (macOS 26, Stream Deck 7.6.1): Claude Code keeps its login in the login keychain (`Claude Code-credentials`), not in `~/.claude/.credentials.json`. Reading it while the keychain is locked shows a macOS password dialog; its lock state can be read without one (`SecKeychainGetStatus` through JXA). `procStart` in `~/.claude/sessions/<pid>.json` is exactly `LC_ALL=C TZ=UTC ps -o lstart=`. Stream Deck's SDK `openUrl` refuses `claude://`. A GUI process gets only `/usr/bin:/bin:/usr/sbin:/sbin` as `PATH`.

## Decision
- **One plugin, two platforms:** the same package runs on Windows and macOS (`OS` lists both). Plan 5 is dropped: a Mac with VibeTribe runs its own hub; a Windows deck still sees Mac sessions as `REM` through the account's session list (0006).
- **Platform seam at the composition roots:** `plugin.ts` and `hub/src/main.ts` choose a platform object once (`darwin` → `mac`, anything else → `windows`, override `VIBETRIBE_PLATFORM`). It carries every platform-specific adapter: data folder, hub config (`windowsHubConfig`/`macHubConfig` over a shared `sharedHubConfig`), jump opener, token store, setup, WSL. No other `process.platform` check in `src` except the reporter.
- **A host id names the environment, not the machine:** the reporter always reports to the hub on its own machine (port file, `127.0.0.1`). Its host id says which local environment a session runs in, as seen by that hub: `win`, `wsl:<distro>` and now `mac`. `hostId("mac", …)` returns the constant `mac` instead of `mac:<hostname>`; the hub's Mac session source uses the same id, so hook events and the session file are one session. Hostnames change with the network on a Mac and are no key.
- **`HostKind` `mac`, badge `MAC`:** sessions of this Mac; `remote`/`REM` stays for other machines.
- **Keychain through `/usr/bin/security`, lock check first:** the item's ACL trusts `/usr/bin/security` (partition `apple-tool:`), so reading through it raises no dialog while the keychain is unlocked; a native addon (Security.framework) would. Before every read, and before starting `claude` to refresh a token, VibeTribe checks the lock state with JXA; locked or unknown means no read, "Sign in" on the keys, a new check after 60 s. Reads are cached 60 s and back off 5 min after a failure. The GitLab token will use the same keychain path (`security -i` over stdin).
- **Mac sessions verified by `ps`:** `/bin/ps -o pid=,lstart= -p …` with `LC_ALL=C`, `TZ=UTC`, compared as exact text; exit 1 without rows means "no such pids".
- **Status key rows per platform:** Windows `WIN WSL REM LIM`, Mac `MAC REM LIM` (plus `CI` with GitLab); a three-row layout for the Mac.

## Alternatives
- **Keep `mac:<hostname>` and map it to `mac` in the hub:** leaves the reporter unchanged, but gives one thing two names and hides a translation in the hub. Rejected for the clean model above.
- **Separate bundles per platform (`CodePathMac`/`CodePathWin`):** double build and smoke test for little gain; the wiring still needs the same split. Rejected.
- **Platform switches spread over the adapters:** against 0001 and the single composition root. Rejected.
- **A native addon or Swift helper for the keychain:** shows a dialog (addon) or adds a binary to sign and ship (helper); `/usr/bin/security` plus JXA need neither. Rejected.
- **Reading the keychain without a lock check:** a background plugin would raise password dialogs. Rejected.

## Consequences
- The reporter bundle changed (`hostId`). Setup compares the installed `reporter.mjs` byte for byte, so after the update every Windows user sees "Update hooks" once; the release notes say so. A fingerprint test (`packages/reporter/test/fingerprint.test.ts`) now fails on any bundle change until it is updated on purpose.
- With a locked keychain, limits and remote sessions show "Sign in" until it is unlocked; a skipped token refresh counts as the hourly attempt, so values can take up to an hour after unlocking unless Claude Code refreshes its token itself. Password dialogs seen while the keychain is locked come from Claude Code, not from VibeTribe.
- Terminal sessions on the Mac have no jump target, as on Windows. Jump, hook setup, CLI sign-in and the GitLab keychain store follow in later phases; until then the Mac inspector hides hooks and GitLab.
- Tests must never call `/usr/bin/security`, `/usr/bin/osascript`, `/usr/bin/open` or `/bin/ps`; CI runs on `ubuntu-latest` and `macos-latest`, the Mac job with DejaVu installed.
