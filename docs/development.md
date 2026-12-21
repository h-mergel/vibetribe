# Development reference

The repo builds two plugins: **VibeTribe Code** (`packages/plugin-code`, `dev.h2k.vibetribe`, sessions and limits, with the hub) and **VibeTribe CI** (`packages/plugin-ci`, `dev.h2k.vibetribe-ci`, GitLab pipelines, no hub). All commands run from the repo root, in the Linux environment that holds the repo (the project is developed in WSL), or natively on a Mac (see "On a Mac"). Commands under "On the real machine" change it or start with its credentials: run them only when the machine's owner agrees. Those starting a Windows process are the only commands that run from Windows against the repo.

## Install from source

Needs Node.js ≥ 24 and pnpm 10.33. Run every command in WSL, inside the repo – or natively on a Mac with `corepack pnpm` ([details](#on-a-mac)).

> [!WARNING]
> Every step changes your real machine (`settings.json`, Stream Deck plugins, profiles). Run them deliberately.

**1. Dependencies**

```bash
pnpm install
```

**2. Install hooks and statusline** – Windows first, then WSL:

```bash
pnpm reporter:build

# Windows (UNC path into the repo)
node \\wsl.localhost\Ubuntu\home\<user>\…\vibetribe\packages\reporter\dist\reporter.mjs setup

# WSL (reuses the Windows token)
node packages/reporter/dist/reporter.mjs setup [--windows-home /mnt/c/Users/<name>]
```

`setup` adds 15 hook events and a statusline passthrough to `~/.claude/settings.json` – with a backup, atomically and idempotently. Other entries and an existing statusline are kept.

On a Mac, skip this step: after step 4, click **Set up** in the key settings, which also copies Stream Deck's Node.js for the hooks.

**3. Build and deploy the plugin**

```bash
pnpm plugin:deploy      # VibeTribe Code
pnpm plugin:deploy ci   # VibeTribe CI, if you want it
```

**4. Quit the Stream Deck app completely and start it again** (on a Mac from the Dock, so it doesn't inherit a terminal's environment).

**5. Place the keys** – drag the actions onto keys, or:

```bash
pnpm profile:layout show  <ProfilesV3>
pnpm profile:layout apply <ProfilesV3> <layout.json> [--write]
```

Without `--write` you only get a preview. `--write` refuses while Stream Deck is running, backs up both manifests and moves other keys to page 2. On a Mac, `show` without a folder reads `~/Library/Application Support/com.elgato.StreamDeck/ProfilesV3`.

VibeTribe CI needs only steps 1, 3 and 4. If a VibeTribe older than 2.0 is installed, deploy Code first: both would write the same GitLab files.

## Everyday

| Command | What it does |
|---|---|
| `pnpm install` | Dependencies (pnpm 10, Node 24) |
| `pnpm exec biome check --write .` | Formats and sorts imports; run before `pnpm check` |
| `pnpm check` | Biome, strict TypeScript and vitest; must pass before every commit |
| `CI=true pnpm check` | Exactly like GitHub Actions |
| `CI= pnpm test …` | Writes new file snapshots (`__snapshots__/*.svg`), which CI never does on purpose; add `-u` to update, then check the diff |
| `pnpm vitest run -t "…"` | Runs matching tests; always quote the filter, an unquoted `>` creates empty files in the repo |

## Tiles

| Command | What it does |
|---|---|
| `pnpm tiles:measure` | Measures every tile text and symbol in both variants with resvg; fails outside the safe area [10, 134] px, below 18 px, or on overlaps. Required after any change to tiles, words or font sizes (skill `tile-check`) |
| `pnpm gallery` | PNG gallery of all tiles in `out/gallery/<comfortable\|compact>/` (144 and 72 px), overview `out/gallery/index.html` |
| `pnpm deck:render <scenario> --after <ms> [--tz <zone>] [--variant comfortable\|compact]` | Renders a scenario's deck state after `<ms>` to `out/deck/<name>.html`; also shows breathing phases |

## Without a Stream Deck

`pnpm plugin:headless` runs hub and deck on port 43799 (it refuses 43710 and the fallback ports), with a mirror at `/debug/keys`.

- Remote sessions without the real interface: `VIBETRIBE_REMOTE_FIXTURE=packages/hub/fixtures/remote/sessions.json pnpm plugin:headless`.
- Press keys through stdin: `press mk2:1:0` or `long mk2:1:0`, then Enter. Jumps are only logged and appear under the jumps heading on `/debug/keys`.

`pnpm hub:simulate <scenario.jsonl> [--url …] [--token-file …]` plays a scenario from `packages/hub/fixtures/scenarios/` (host `sim`) against a running hub and finds the Windows token from WSL itself. If the plugin runs on a fallback port, pass `--url http://127.0.0.1:<port>`.

## Build and package

| Command | What it does |
|---|---|
| `pnpm --filter @vibetribe/reporter build` | Bundles the reporter to `packages/reporter/dist/reporter.mjs` (one file, `node:` imports only) |
| `pnpm hub:build` | Bundles the hub to `packages/hub/dist/hub.mjs` |
| `pnpm plugin:build` | Bundles the plugin to `packages/plugin-code/dev.h2k.vibetribe.sdPlugin/bin/plugin.js` and generates the bundled profile `profiles/VibeTribe.streamDeckProfile` (git-ignored, `scripts/bundled-profile.ts`) |
| `pnpm plugin:build ci` | Bundles VibeTribe CI to `packages/plugin-ci/dev.h2k.vibetribe-ci.sdPlugin/bin/plugin.js` and generates its bundled profile `profiles/VibeTribe CI.streamDeckProfile` |
| `pnpm plugin:pack` | Builds, runs `streamdeck validate`, packs to `dist/dev.h2k.vibetribe/dev.h2k.vibetribe.streamDeckPlugin` and writes Maker Console media to `dist/dev.h2k.vibetribe/marketplace/`; with DejaVu Sans installed it also refreshes `docs/readme/setup.png`. The thumbnail and `gallery-1-deck` need the official MK.2 image (`VIBETRIBE_DEVICE_IMAGE`, default `assets-local/mk2-front.png`); without it the command still packs and names what it skipped |
| `pnpm plugin:pack ci` | Builds VibeTribe CI, validates and packs it to `dist/dev.h2k.vibetribe-ci/`; Code's output stays |

The plugin scripts (`plugin:build`, `plugin:pack`, `plugin:deploy`, `plugin:headless`, `deck:render`, `profile:layout`, `drift`) take `code` (the default) or `ci` as their first argument (`scripts/plugin.mjs`); `plugin:headless`, `deck:render` and `profile:layout` exist for Code only and say `not available for ci`. `scripts/pack.sh` and `scripts/deploy.sh` take `<plugin-dir> <uuid>`; each plugin packs in its own `dist/stage/<uuid>` and `dist/<uuid>`.

## On the real machine (consent)

- `node packages/reporter/dist/reporter.mjs setup [--uninstall]` adds or removes hooks and the statusline passthrough in `~/.claude/settings.json` (backup, atomic). Order: Windows first (through the `\\wsl.localhost` path, creates the token), then WSL.
- `pnpm plugin:deploy` copies the plugin to `%APPDATA%\Elgato\StreamDeck\Plugins\dev.h2k.vibetribe.sdPlugin`. Then quit the Stream Deck app **completely** and start it again: `streamdeck://plugins/restart/dev.h2k.vibetribe` does nothing outside developer mode, and a first install needs the restart too. A `.streamDeckPlugin` of the same version isn't reinstalled by the app, so deploy instead. `pnpm plugin:deploy ci` does the same for `dev.h2k.vibetribe-ci.sdPlugin`.
- `node <path>\packages\hub\dist\hub.mjs` starts the hub on its own under Windows and reads real session files and credentials. Never alongside the plugin.
- `pnpm profile:layout show <ProfilesV3>` and `apply <ProfilesV3> <layout.json> [--write]` rearrange page 1 of the MK.2 profile and move other keys with their images to page 2. Other keys stay byte for byte; it aborts rather than lose anything; without `--write` it only previews. `--write` refuses while `StreamDeck.exe` runs, backs up both manifests as `manifest.json.vibetribe-<time>.bak`, writes atomically (page 2 before page 1), reads back and restores on failure. `--i-checked-streamdeck-is-closed` overrides only "can't check", never a running app. Back up `%APPDATA%\Elgato\StreamDeck\ProfilesV3` first.
- `pnpm e2e:live --spend-tokens` is a real end-to-end run that **costs tokens** (Haiku, one turn "ok", at most $0.05 per host): `claude -p` in a throwaway folder with the installed hooks against the hub in the running Stream Deck app. Never add `--bare`: it switches off the hooks and makes the test worthless. It checks Haiku without an API key, hooks, Done on the deck, the session file and the disappearance at the end via `/debug/state.json`, and prints the cost. Never in `pnpm check` or CI: without the flag or with `CI` set it exits 2. If aborted early, its session stays on the deck until the hub removes it. Windows uses `claude.exe`; WSL only if `claude` is on the `PATH`.

## Read-only check

`pnpm drift` checks, read-only and without a model call, whether the undocumented interfaces of VibeTribe Code still look the way the code reads them: Desktop folder, pins, Desktop session files, session files on Windows and WSL, credentials, session list, usage, ports, port file, the running hub and the plugin folder. GitLab is not part of it; that is `pnpm drift ci` below. One line per assumption (`ok`, `changed: …`, `skipped: …`), exit 1 on drift, never titles, ids, content or tokens. Run it after each update of Claude Desktop, Claude Code, Windows, WSL or macOS, and whenever pins, "seen" or jumps silently stop working. It needs no consent.

`pnpm drift ci` checks GitLab for VibeTribe CI: address and projects from CI's copy `gitlab-settings.json` in the data folder (`%APPDATA%\vibetribe`, from WSL through the Windows profile; on a Mac `~/Library/Application Support/vibetribe`), the token from `%USERPROFILE%\.vibetribe\gitlab-token` through Windows PowerShell (DPAPI) or from the keychain on a Mac. With both it requests the account, the first project's pipelines and its failed jobs, read-only; without the copy it says `gitlab: skipped: settings not readable`, without a token `gitlab: skipped: no usable token`. Counts and status only, never the token, the address or a project. It needs no consent.

## On a Mac

The repo also lives natively on a Mac, and the plugin runs there with its own hub config: sessions of this Mac (`MAC`), usage and remote sessions with the login from the keychain, jumps through `/usr/bin/open -b com.anthropic.claudefordesktop`, hook setup from the inspector, sign-in in Terminal, and for VibeTribe CI the GitLab token in the keychain (spec `docs/superpowers/specs/2026-12-06-macos-design.md`, ADR 0014).

- `corepack enable pnpm` once (or prefix every command with `corepack pnpm`); everything else in "Everyday" is the same.
- `brew install --cask font-dejavu` before `pnpm check`: without DejaVu Sans resvg falls back to system fonts and the measuring tests fail.
- `VIBETRIBE_PLATFORM=windows|mac` overrides the automatic choice (`darwin` gives `mac`); `VIBETRIBE_NO_ACCOUNT=1` reads no credentials and looks for no `claude` (no keychain access).
- `pnpm plugin:deploy` (consent) copies the plugin to `~/Library/Application Support/com.elgato.StreamDeck/Plugins/dev.h2k.vibetribe.sdPlugin`. Then quit Stream Deck completely (`osascript -e 'quit app "Elgato Stream Deck"'`, which reports `-128` but quits) and start it again from the Dock, so it does not inherit a terminal's environment. `pnpm plugin:deploy ci` does the same for `dev.h2k.vibetribe-ci.sdPlugin`.
- Hook setup (consent): **Set up** in the inspector copies Stream Deck's Node to `~/.vibetribe/node-<version>` (mode `0755`) next to `reporter.mjs`. Prefer it over `node packages/reporter/dist/reporter.mjs setup`, which would make the hooks run your own `node`.
- Sign-in: a press on `Sign in` writes `~/.vibetribe/sign-in.command` (mode `0700`, `claude auth login` without API keys from the environment) and opens it with `/usr/bin/open -a Terminal`. It runs on the press without a keychain lock check, so any password prompt then comes from Claude Code itself.
- Keychain: the plugins read it only through `/usr/bin/security` after a dialog-free JXA lock check; for Code locked or unknown means no read and `Sign in`. VibeTribe CI's GitLab token is the generic password of service `dev.h2k.vibetribe.gitlab`, account = origin.
- `pnpm drift` runs natively and checks the Mac side: Desktop folder, pins, Desktop session files, session files and `procStart` of live pids, the keychain login (lock check first, only "entry present, field names fit"), session list, usage, port file and the plugin folder. No WSL lines. `pnpm drift ci` runs natively too and reads the token from the keychain.
- `pnpm profile:layout show` without a folder reads `~/Library/Application Support/com.elgato.StreamDeck/ProfilesV3`; `apply … --write` refuses while `pgrep -x "Stream Deck"` finds the app.
- `pnpm e2e:live` and `packages/plugin-ci/scripts/probe-dpapi.ts` drive Windows only and stop on a Mac with a message.
- Logs: `~/Library/Application Support/vibetribe/logs/plugin.log`, `hub.log` and `ci.log`.

## Debugging

VibeTribe CI has no hub, debug page or headless mode: use its log and `pnpm drift ci`.

- Hub: `http://127.0.0.1:<port>/debug` and `/debug/state.json`. The port is in `%USERPROFILE%\.vibetribe\port` (on a Mac `~/.vibetribe/port`) or the log line `hub listening on …`, usually 43710.
- Plugin: `/debug/keys` (HTML) and `/debug/keys.json` mirror the last accepted images. The page reloads each second and can't show breathing at 4 frames/s; use `pnpm deck:render --after` for that.
- Logs in `%APPDATA%\vibetribe\logs` (on a Mac `~/Library/Application Support/vibetribe/logs`): `plugin.log` (Code's plugin), `hub.log` (Code's hub) and `ci.log` (VibeTribe CI). Log lines never hold a token, a title, an address or a project.
- Environment variables of Code: `VIBETRIBE_MAX_FRAMES` (1–100, default 10) and `VIBETRIBE_VARIANT` (`comfortable` by default, or `compact`; anything else falls back to `comfortable`) reach the plugin only after a full restart of the app (on Windows e.g. `setx VIBETRIBE_VARIANT compact`).

## Add a device

Only the Stream Deck MK.2 is supported so far. A model with keys only (XL, Mini, Neo) is a row in a table plus one layout per plugin; nothing in the domains, the deck logic or `render` changes.

1. **Device table:** add a row to `DEVICES` in `packages/deck/src/devices.ts` with the SDK's `device.type`, the profile model id (`Device.Model`), columns and rows. Only this table and the layouts may know device types (`test/boundaries.test.ts`).
2. **Model and page shape:** the `.streamDeckProfile` format is undocumented. Take the model id and the page structure from a profile you export from the real device in the Stream Deck app, not from guesses.
3. **Layouts:** add a `BundledProfile` (`@vibetribe/deck`) for the new device type to each plugin's `src/layouts.ts` (`packages/plugin-code`, `packages/plugin-ci`), one role per key, and the matching `Profiles` entry to each manifest.
4. **Tests:** each plugin's `test/layouts.test.ts` checks that every layout fits its device, and its `manifest.test.ts` (Code: `layouts.test.ts`) that the manifest's `Profiles` match the layouts; Code's `bundled-profile.test.ts` runs the profile check on its generated profile, CI's checks the generated layout. Add cases where the new grid differs.
5. **Device check:** you run it on your device: `pnpm plugin:deploy` and `pnpm plugin:deploy ci`, a full restart of Stream Deck, then both bundled profiles, every key, presses and long presses. Say in the pull request what you checked.

The Stream Deck + (dials and touch strips) needs new input and drawing paths and gets its own spec first.

## Contributing

Contributions come as pull requests to this repo. For anything beyond a small fix, start with a short spec and plan (what changes, why, which packages, how it is tested) and agree on it in an issue before writing code. Work test-first; `pnpm exec biome check --write .` and `pnpm check` must pass.

## Documentation language

Product text, code, comments, commits, ADRs and agent guides are English. The spec, design notes and research are German.
