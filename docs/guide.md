# VibeTribe Code: user guide

The details behind the [README](../README.md): every key, opencode, sign-in, settings, limitations, troubleshooting and uninstall. VibeTribe CI has [its own page](../packages/plugin-ci/README.md).

## Requirements

- Windows 10 or later (tested on Windows 11), optionally WSL2 with any distribution, or macOS 13 or later (tested on macOS 26, Apple silicon)
- Stream Deck app 7.1 or later (tested with 7.6) and a **Stream Deck MK.2**
- Claude Code signed in; on Windows the copy inside Claude Desktop is enough, on a Mac `claude` must be in one of the folders [Sign in](#sign-in) lists. Limits and remote sessions need one sign-in of their own, even if you are signed in to Claude Desktop

Remote sessions from other machines show up through your account's session list. A Mac with its own Stream Deck runs its own VibeTribe; a Windows deck shows that Mac's sessions as `REM`.

## Keys and layout

VibeTribe Code ships eight actions (category "VibeTribe"). **API Credits** is a plain link key (see the table below). Two ways to use the other seven:

**The live key and the ready-made profile (15-key Stream Deck hardware such as the MK.2, not Stream Deck Mobile or the Virtual Stream Deck).** Drag the action **VibeTribe** onto your main screen. It shows the logo's circle live, next to your own keys: the large top dot is the most urgent session waiting for you, in its state color; the other dots are further sessions by priority; a ring is a free place; the number in the center counts the waiting sessions. A red frame means the hub has a problem (a thin amber one: stale data); the status key says which. A press opens the plugin's ready-made profile with only VibeTribe keys, and its top-left **Back** key (a return arrow: up, then left) returns you to the profile you came from:

```
Back    │ Inbox  │ 5h     │ Week   │ Extra
Status  │ Slot 1 │ Slot 2 │ Slot 3 │ Slot 4
Slot 5  │ Slot 6 │ Slot 7 │ Slot 8 │ Slot 9
```

Installing the plugin never changes what you see: the profile is only added when you first press the key (the app may ask you to confirm) and only opens on a press. On a device without a matching profile the key shows the alert triangle.

**Your own layout.** Place the other actions on any keys – the plugin adapts to whatever you place. A suggestion for page 1:

```
Apps    │ 5h     │ Week   │ Inbox  │ Status
Extra   │ Slot 1 │ Slot 2 │ Slot 3 │ Slot 4
Page 2  │ Slot 5 │ Slot 6 │ Slot 7 │ Slot 8
```

| Key | Short press | Long press (≥ 600 ms) |
|---|---|---|
| **VibeTribe** | open the ready-made profile; as `Back` inside it, return to the previous profile | – |
| **Slot** | open the session in Claude Desktop | mark as seen |
| **Inbox** | jump to the most urgent session, again within 5 s for the next (`2/3`) | acknowledge all `Done` |
| **5h / Week** | refresh the limit (at most every 120 s); while it shows `Sign in` or `Login 2d`, [sign in](#sign-in) | sign in while it shows `Sign in` or `Login 2d` |
| **Extra** | open `claude.ai/settings/usage`; while it shows `Sign in`, [sign in](#sign-in) | sign in while it shows `Sign in` |
| **Status** | show all sources for 5 s (four on Windows, three on a Mac) | open the debug page |
| **API Credits** | open `platform.claude.com/dashboard`, where your API credit balance is (no API reports the balance, so the key shows no number) | – |

Slots are stable: a session keeps its slot for as long as it lives. Sessions that need attention push calm ones out of the slots; those that need attention and still have no key are counted on the inbox as `+N`; calm ones without a key are not counted. Add as many slot keys as you like – the plugin uses every one you place.

**Pinned sessions:** with *Prefer pinned sessions* on (click a slot key in the Stream Deck app; the checkbox is in its settings, on by default), sessions pinned in Claude Desktop's sidebar win a slot over unpinned ones in the same state, and alarms push out unpinned sessions first. A running session still beats a pinned one that is idle.

## Setup in detail

Your Claude settings stay untouched until you click **Set up**. Setup adds 15 hook events and a statusline passthrough to `~/.claude/settings.json` – with a backup next to it (`settings.json.vibetribe-<time>.bak`), atomically and idempotently; other entries and your own statusline keep working. It also writes the reporter (`reporter.mjs`) and a copy of Stream Deck's Node.js that runs it (`node-<version>.exe`, about 90 MB) to `%USERPROFILE%\.vibetribe` – on a Mac `node-<version>` in `~/.vibetribe` – because Stream Deck's own Node.js moves with every app update. On a Mac, setup refuses a home folder whose path contains `"`, `$`, `` ` `` or `\` and changes nothing. Claude Code sessions report to VibeTribe as soon as they pick up the new settings; restart a session that stays missing.

After a plugin update the status key may show `Setup` again: click **Update**, then **Update in WSL** if you set up WSL too. Everyone sees this once after updating to version 1.3, 1.3.3 or 2.0.

opencode shows `Not found` if it never ran here.

**WSL.** The WSL section appears once VibeTribe has found your default distribution. Setup there needs Node.js 20 or later on the login `PATH` (`~/.profile`); older `apt` packages (Ubuntu 22.04: 12, 24.04: 18) are too old, and Node.js from nvm or fnm is usually not on that `PATH`. Run this in WSL once: `sudo ln -s "$(readlink -f "$(command -v node)")" /usr/local/bin/node`. After an update of VibeTribe, look at the settings again: WSL has its own button, **Update in WSL**.

**On a Mac** the limits and remote sessions come from your login keychain. VibeTribe never shows a keychain dialog: while the keychain is locked, the limit keys and remote sessions show `Sign in` until you unlock it. A password prompt you see then comes from Claude Code itself, not from VibeTribe.

## opencode

1. Install opencode and start it once.
2. In the settings of any VibeTribe key, click **Set up** or **Update**. The settings show Claude Code and opencode on a line each; if opencode is there, the same click adds VibeTribe's plugin to it (`~/.config/opencode/plugins/vibetribe.js`). For opencode in WSL, click **Set up in WSL**.
3. Restart opencode, its background server too: `opencode service restart`, or your own service if one starts it (e.g. `sudo systemctl restart opencode`). A key appears as soon as you send something.

- **A press** opens the session in opencode Desktop. For a session in WSL, enter the address of opencode's web client (e.g. `http://localhost:4096`, as you use it in the browser) under **opencode web address (WSL)** in any VibeTribe key's settings; that part appears once VibeTribe has found WSL. A press then opens the session in your browser, in a new tab each time. The inbox key doesn't open tabs; it shows `No link` for these sessions. Without an address, the key says `No link` and the session counts as seen.
- **A key leaves** when you delete or archive its session, about 35 s after opencode quits, or after 30 min in which nothing ran, waited for you or stood unseen. opencode doesn't report closed windows.
- **What the plugin reports:** state, tool names, session title and working folder, to the hub on your own machine – never prompts or content. If VibeTribe isn't running, nothing happens.
- **Limits** stay Claude's: opencode has no counterpart to the 5-hour and weekly limit.
- **Remove** deletes the plugin again.
- Tested with opencode 2.5 on Windows and in WSL; not yet on a Mac.

## Sign in

The limit keys and remote sessions need Claude Code's own login; VibeTribe has no login of its own. While a limit key shows `Sign in` (the status key says `Sign in` too), press or hold it: a console window opens with `claude auth login` (on a Mac, a Terminal window).

1. Confirm in the browser that opens.
2. If the window asks for a code, paste the one the browser shows.

The limits return within half a minute. If the key opens this section instead, VibeTribe found no `claude` (see below): install Claude Code, then press the key again (on a Mac, restart the Stream Deck app first). Run the same command in WSL only if you use the CLI there.

Being signed in to Claude Desktop isn't enough: its login is separate, and VibeTribe can't read it.

A login lasts about four weeks. In its last three days the 5h and Week keys show `Login 3d`, `Login 5h` and so on in amber; pressing one signs in again right away, before anything goes down.

Within the login, the access token expires after a few hours. VibeTribe never renews it itself: about once an hour it asks the Claude Code CLI on Windows to do it, without a model call and without a visible session. For that, the plugin has to find a `claude.exe`. It looks in this order, again each time it needs one:

1. on the `PATH`
2. in `%USERPROFILE%\.local\bin` (the native installer)
3. inside Claude Desktop, which brings its own copy

Claude Code only in WSL, or only from npm (`claude.cmd`), isn't enough: the limit keys fall back to `Sign in` once the login expires.

On a Mac the plugin doesn't see your shell's `PATH`; it looks for `claude` in `~/.local/bin`, `~/.claude/local`, `/opt/homebrew/bin` and `/usr/local/bin`. Without one of those, the limit keys fall back to `Sign in` once the login expires. Each press on `Sign in` writes `~/.vibetribe/sign-in.command` and opens it in Terminal. While your keychain is locked, the limit keys show `Sign in` too: unlock it (log in to your Mac) and the values come back; Claude Code itself may ask for your password.

## Settings

Environment variables only take effect after a full restart of the Stream Deck app (e.g. `setx VIBETRIBE_VARIANT compact`).

| Variable | Default | Meaning |
|---|---|---|
| `VIBETRIBE_VARIANT` | `comfortable` | `comfortable` (larger type) or `compact` (more detail) |
| `VIBETRIBE_MAX_FRAMES` | `10` | frames per second for the whole plugin (1–100) |
| `VIBETRIBE_PORT` | `43710` | first hub port; if it is taken, the hub falls back to `37710`, `31710`, `25710` |
| `VIBETRIBE_WSL_DISTRO` | WSL's default distribution | WSL distribution; `none` turns WSL off |
| `VIBETRIBE_WSL_USER` | detected | WSL user |

*Prefer pinned sessions* is a checkbox in the settings of the session slot action in the Stream Deck app; it applies to all slots at once and takes effect immediately.

Logs live in `%APPDATA%\vibetribe\logs\`, on a Mac in `~/Library/Application Support/vibetribe/logs/` (rotated, never containing tokens).

## Limitations

- Windows (with optional WSL) and macOS; no Linux. On a Mac, VibeTribe shows only that Mac's sessions and remote ones; it does not forward them to a Windows deck.
- Usage, the session list and Claude Desktop's own files are **undocumented** and may break at any time (Claude Desktop already moved its data folder once). The deck shows outages calmly as `As of 14:32`, `Sign in` or `Offline`; the hub checks its local assumptions every hour and logs a `drift:` line when one breaks. From source, run `pnpm drift` after updates of Claude Desktop, Claude Code, Windows, WSL or macOS.
- Remote sessions are coarser: no tool name, no background jobs, no distinction between approval and question, up to 20 s delay. Once you have read a remote turn, it no longer counts as waiting – unless Claude is still running; then it stays loud.
- The remote list rarely marks a turn as read, so a remote `Input` also goes calm once you have pressed its slot or landed on it from the Inbox, and stays calm until the session has something new. While Claude is still running, it stays `Input` after you look at it: that is usually a real approval request. Opening a remote session only in Claude Desktop or on claude.ai isn't detected, and after a plugin restart it shows `Input` again until you look at it again from the deck.
- Pins only work for sessions in Claude Desktop's Code tab; pinned remote or cloud sessions are not read.
- A session that is already open in Claude Desktop when it finishes stays `Done` until you jump to it from the deck or click another session and back.
- `Done` of local sessions, opencode's included, is lost on a plugin restart (remote `Done` comes back, because the remote list reports unread sessions); background jobs are kept.
- Non-Latin titles (e.g. Japanese) are missing from the tile font.

## Troubleshooting

| You see | What it means | What to do |
|---|---|---|
| The VibeTribe actions don't appear | The Stream Deck app hasn't loaded the plugin | Quit the app completely (tray icon too) and start it again – `streamdeck://plugins/restart/…` doesn't work outside developer mode |
| `Port in use` on the status key | None of the four ports (43710, 37710, 31710, 25710) is free – e.g. WSL's mirrored networking reserves a moving block of ports, or a standalone `hub.mjs` runs | The plugin retries every 5 s on its own. `pnpm drift` shows which ports are blocked; stop the other process if there is one |
| Pins or "opened in Claude Desktop" stopped working | Claude Desktop changed its files with an update | `plugin.log` has a `drift:` line naming what moved; please open an issue. From source, `pnpm drift` checks every assumption |
| An alert triangle on the VibeTribe key | No ready-made profile for this device (it exists for 15-key Stream Deck hardware only), or the request could not be sent | Place the keys yourself; `plugin.log` names the reason |
| A red or amber frame on the VibeTribe key | Same problem the status key reports (red: `Setup`, `Port in use`, a source that is down; amber: stale data) | Open the ready-made profile and read the status key |
| `Setup` on the status key | Claude Code's hooks or opencode's plugin are not set up yet, or they are older than the plugin, on Windows, in WSL or on your Mac | Click a VibeTribe key in the Stream Deck app, then **Set up** or **Update**; if it stays, **Update in WSL** |
| `No token` on the status key | The plugin could not create `%USERPROFILE%\.vibetribe\token` (on a Mac `~/.vibetribe/token`) | See `plugin.log`; check that the folder is writable |
| `As of 14:32` | The last usage data is older than 15 min | Usually temporary; short-press the key to refresh (at most every 120 s) |
| `Sign in` on the limit keys or the status key | The Claude login is missing or expired; on a Mac also a locked keychain | Press a limit key and confirm in the browser ([Sign in](#sign-in)). If it keeps coming back, VibeTribe finds no `claude.exe` and can't renew the login ([Sign in](#sign-in) lists where it looks). On a Mac, unlock the keychain and check that `claude` is in one of the folders [Sign in](#sign-in) lists |
| `Login 2d` in amber on 5h and Week | The login runs out in that time | Press the key and sign in again ([Sign in](#sign-in)) |
| A slot shows `No link` | The session has no deep link (e.g. CLI in a terminal) | Expected – only sessions Claude Desktop or opencode Desktop knows can be opened, and opencode sessions in WSL once the web client's address is set ([opencode](#opencode)). The press still marks the session seen |
| Sessions from WSL are missing | WSL is not set up, or your sessions run in another distribution | Click **Set up in WSL**; VibeTribe follows your default distribution (`wsl -l -v`, marked `*`), or set `VIBETRIBE_WSL_DISTRO` |
| opencode sessions are missing | opencode hasn't loaded VibeTribe's plugin yet, or it is opencode 1 | Set up or update the hooks where opencode runs (for WSL: **Set up in WSL** or **Update in WSL**). Then restart opencode with its background server ([opencode](#opencode)) and send something |

Hold the status key to open the debug page at `http://127.0.0.1:<port>/debug` (the port is in `%USERPROFILE%\.vibetribe\port`, on a Mac `~/.vibetribe/port`, usually `43710`); logs are in `%APPDATA%\vibetribe\logs\`, on a Mac in `~/Library/Application Support/vibetribe/logs/`.

## Uninstall

- **Hooks:** click **Remove** (and **Remove from WSL**) in the settings of any VibeTribe key, before you remove the plugin. Without the plugin, in PowerShell: `& (Get-Item "$env:USERPROFILE\.vibetribe\node-*.exe")[0] "$env:USERPROFILE\.vibetribe\reporter.mjs" setup --uninstall`; in WSL: `node ~/.vibetribe/reporter.mjs setup --uninstall`; on a Mac: `~/.vibetribe/node-<version> ~/.vibetribe/reporter.mjs setup --uninstall`. Each removes only VibeTribe's own entries and restores your previous statusline.
- **Files:** removing the hooks leaves the reporter, the Node.js copy and the token in place. Delete `%USERPROFILE%\.vibetribe` (and `~/.vibetribe` in WSL or on a Mac) afterwards if you want them gone.
- **Plugin:** uninstall it in the Stream Deck app. From source: with the app closed, delete `%APPDATA%\Elgato\StreamDeck\Plugins\dev.h2k.vibetribe.sdPlugin` (on a Mac `~/Library/Application Support/com.elgato.StreamDeck/Plugins/dev.h2k.vibetribe.sdPlugin`); optionally `%USERPROFILE%\.vibetribe` and `%APPDATA%\vibetribe` (on a Mac `~/.vibetribe` and `~/Library/Application Support/vibetribe`).
- **Profile layout:** restore from the `.bak` files or your own backup.
