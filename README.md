<p align="center">
  <img src="docs/readme/hero.png" alt="VibeTribe's ready-made profile on a Stream Deck MK.2: Back, inbox, limits, status and one session key in each of the nine states" width="100%">
</p>

<p align="center">
  <b>Who needs you, for how long – one press takes you there.</b><br>
  A Stream Deck plugin for all your Claude Code and opencode sessions, plus your 5-hour limit, weekly limit and extra usage.
</p>

<p align="center">
  <a href="https://github.com/h-mergel/vibetribe/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/h-mergel/vibetribe/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://marketplace.elgato.com/product/vibetribe-823b820e-a42b-4b75-8c65-a1045c7053ec"><img alt="Elgato Marketplace: version 1.3, free" src="https://img.shields.io/badge/Elgato%20Marketplace-1.3%20·%20free-FFB524?style=flat-square&labelColor=0E1116"></a>
  <img alt="Platform: Windows 10+ with optional WSL2, macOS 13+" src="https://img.shields.io/badge/Windows%2010%2B%20·%20WSL2-macOS%2013%2B-3D8EF5?style=flat-square&labelColor=0E1116">
  <img alt="Stream Deck SDK v3, app 7.1+" src="https://img.shields.io/badge/Stream%20Deck-SDK%20v3%20·%207.1%2B-A9B2BF?style=flat-square&labelColor=0E1116">
  <img alt="Node.js 24+" src="https://img.shields.io/badge/node-%E2%89%A524-30D6A4?style=flat-square&labelColor=0E1116">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-C3CDDA?style=flat-square&labelColor=0E1116">
  <a href="https://ko-fi.com/h2kdev"><img alt="Buy me a coffee on Ko-fi" src="https://img.shields.io/badge/Ko--fi-buy%20me%20a%20coffee-FF5E5B?style=flat-square&labelColor=0E1116&logo=kofi&logoColor=white"></a>
</p>

---

<p align="center">
  <img src="docs/readme/demo.gif" alt="Animated deck: the live key on a main screen fills up as sessions need you, one press opens the profile with all nine states, another jumps to a session and goes quiet, Back returns to your own keys" width="640">
</p>

## Why

Run a few Claude Code sessions in parallel and you quickly lose track: which one is waiting for approval? Which one is done? Which one has been stuck on a question for ten minutes? VibeTribe puts the answer on the keys of an **Elgato Stream Deck MK.2**. Every tile shows **state, waiting time and origin** – and one press opens the session in Claude Desktop.

- **Every source on one deck:** Windows, WSL or your Mac, the Code tab in Claude Desktop, and Remote Control sessions on other machines.
- **opencode too:** sessions of opencode 2 show on the same keys ([opencode](#opencode-optional)).
- **Calm until you're needed:** only sessions that need you get a thick frame and a tint. A new request breathes for its first 30 s, then pulses briefly once a minute – never more than two keys at once.
- **One press takes you there:** press a slot to open its session in Claude Desktop; the inbox key cycles through everything that's waiting. Opening a session in Claude Desktop yourself counts as seen too.
- **Your pins first:** sessions pinned in Claude Desktop's sidebar keep their keys (switchable).
- **Limits at a glance:** 5-hour and weekly limits with a pace marker, extra usage against your monthly cap.
- **Local:** the plugin is its own hub. No telemetry, no prompts, no separate service.

## One key on your main screen

<p align="center">
  <img src="docs/readme/live-key.png" alt="The live key in six states: free rings, calm dots, an amber top dot with the number 1, dots in several state colors with the number 4, a thin amber frame and a thick red frame" width="100%">
</p>

You don't have to give up a profile for VibeTribe. Drag the action **VibeTribe** between your own keys:

- **Your keys stay:** installing the plugin changes nothing you see. The ready-made profile is only added on your first press.
- **See who waits without switching:** the large top dot is the most urgent session in its state color, the number counts who waits, the other dots follow by priority.
- **New requests catch your eye:** the top dot breathes with its session, so a glance at your own profile is enough.
- **Problems don't hide:** a red frame means the hub has a problem, a thin amber one means stale data.
- **The whole deck is one press away:** a press opens every session and limit; **Back** returns you to the profile you came from.

The ready-made profile needs 15-key Stream Deck hardware; see [Layout and keys](#layout-and-keys).

## The tiles

<p align="center">
  <img src="docs/readme/tiles.png" alt="VibeTribe's nine session states and seven overview tiles, among them the live key and Back" width="100%">
</p>

Every state is **triple-coded** – color, a distinct shape and a word – so it works without color vision too. A filled symbol means *unseen*, an outline means *seen*; once you've seen a session, only a thin frame remains.

| State | Meaning | Behavior |
|---|---|---|
| **Approve** | permission needed | thick frame, breathes for 30 s, then reminders |
| **Input** | Claude has a question | thick frame, breathes for 30 s, then reminders |
| **Error** | `Server`, `Billing`, `Rate limit`, `Overloaded` | thick frame, never breathes |
| **Done** | finished, not yet seen | thick frame, never breathes |
| **Limited** | rate limited / overloaded | calm |
| **Working** | a tool or subagent is running | moving dot |
| **n jobs** | background jobs (shell, subagent) | calm, survives a plugin restart |
| **Idle** | waiting quietly; says **Compact** after Claude compacted the conversation in the background, until your next message | calm |
| **Offline** | remote session without a signal (90 s) | dashed, removed after 210 s |

The origin is always in the bottom right: `WIN`, `WSL`, `MAC` or `REM`; for an [opencode](#opencode-optional) session it stands in a light box. Waiting time reads `42 s`, `3 min`, `1:05 h`, `12 h`.

### Set up in one click

<p align="center">
  <img src="docs/readme/setup.png" alt="Three setup steps – install VibeTribe, click any VibeTribe key, click Set up hooks – above a drawing of the key settings in the Stream Deck app" width="100%">
</p>

## Layout and keys

<p align="center">
  <img src="docs/readme/deck.png" alt="A Stream Deck MK.2 with the ready-made profile, labelled: Back, inbox, limits, status, sessions that need you, and calm sessions" width="100%">
</p>

VibeTribe ships ten actions (category "VibeTribe"). **Pipelines** and **Pipeline** belong to the optional [GitLab pipelines](#gitlab-pipelines-optional) and do nothing until you switch them on; **API Credits** is a plain link key (see the table below). Two ways to use the other seven:

**The live key and the ready-made profile (15-key Stream Deck hardware such as the MK.2, not Stream Deck Mobile or the Virtual Stream Deck).** Drag the action **VibeTribe** onto your main screen. It shows the logo's circle live, next to your own keys: the large top dot is the most urgent session waiting for you, in its state color; the other dots are further sessions by priority; a ring is a free place; the number in the center counts the waiting sessions. A red frame means the hub has a problem (a thin amber one: stale data); the status key says which. A press opens the plugin's ready-made profile with only VibeTribe keys, and its top-left **Back** key (a left arrow) returns you to the profile you came from:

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
| **Status** | show all sources for 5 s (four on Windows, three on a Mac; one more with GitLab on) | open the debug page |
| **API Credits** | open `platform.claude.com/dashboard`, where your API credit balance is (no API reports the balance, so the key shows no number) | – |

Slots are stable: a session keeps its slot for as long as it lives. Sessions that need attention push calm ones out of the slots; anything that doesn't fit is counted on the inbox as `+N`. Add as many slot keys as you like – the plugin uses every one you place.

**Pinned sessions:** with *Prefer pinned sessions* on (click a slot key in the Stream Deck app; the checkbox is in its settings, on by default), sessions pinned in Claude Desktop's sidebar win a slot over unpinned ones in the same state, and alarms push out unpinned sessions first. A running session still beats a pinned one that is idle.

## opencode (optional)

VibeTribe also shows the sessions of [opencode](https://opencode.ai) 2, on the same keys as Claude Code's. Their origin stands in a light box.

1. Install opencode and start it once.
2. In the settings of any VibeTribe key, click **Set up hooks** or **Update hooks**. If opencode is there, this also adds VibeTribe's plugin to it (`~/.config/opencode/plugins/vibetribe.js`). For opencode in WSL, click **Set up in WSL**.
3. Restart opencode, its background server too: `opencode service restart`, or your own service if one starts it (e.g. `sudo systemctl restart opencode`). A key appears as soon as you send something.

- **A press** opens the session in opencode Desktop. For a session in WSL, enter the address of opencode's web client (e.g. `http://localhost:4096`, as you use it in the browser) under **opencode in WSL** in the WSL part of any VibeTribe key's settings; that part appears once VibeTribe has found WSL. A press then opens the session in your browser, in a new tab each time. The inbox key doesn't open tabs; it shows `No link` for these sessions. Without an address, the key says `No link` and the session counts as seen.
- **A key leaves** when you delete or archive its session, about 35 s after opencode quits, or after 30 min in which nothing ran, waited for you or stood unseen. opencode doesn't report closed windows.
- **What the plugin reports:** state, tool names, session title and working folder, to the hub on your own machine – never prompts or content. If VibeTribe isn't running, nothing happens.
- **Limits** stay Claude's: opencode has no counterpart to the 5-hour and weekly limit.
- **Remove hooks** deletes the plugin again.
- Tested with opencode 2.5 on Windows and in WSL; not yet on a Mac.

<sub>VibeTribe is not affiliated with, endorsed or sponsored by the makers of opencode.</sub>

## GitLab pipelines (optional)

VibeTribe can also show your GitLab™ pipelines. It is **off by default**: while it is off, no GitLab code runs, nothing is requested, no token is read, and the Claude keys look exactly as before. The Claude keys and the status key's Claude health never depend on GitLab.

<sub>GITLAB is a trademark of GitLab Inc. in the United States and other countries and regions. VibeTribe is not affiliated with, endorsed or sponsored by GitLab Inc.</sub>

**Switch it on**

1. Click any VibeTribe key in the Stream Deck app. Every VibeTribe action has the switch **GitLab pipelines** in its settings.
2. The address is `https://gitlab.com` unless you change it (an `https` address only). Changing it removes the saved token, because a token is bound to the address it was entered for.
3. Create a personal access token in GitLab (Preferences, Access tokens) and give it the scope `read_api`. VibeTribe only reads, so a token with more rights is not needed. If keys still ask for a token, the troubleshooting table below says what to do.
4. Paste the token into the settings and click **Save token**. On Windows it is encrypted with Windows DPAPI for your user account (`%USERPROFILE%\.vibetribe\gitlab-token`); on a Mac it goes into your login keychain (service `dev.h2k.vibetribe.gitlab`, account = the address). There is no plaintext copy, and it is never shown again, logged or put in the Stream Deck settings. The settings show who you are signed in as and when the token expires.
5. Add up to 20 projects by path (for example `group/app`). The settings show each project or the reason it was refused.
6. **Remove token** (in the settings of every VibeTribe key) deletes the token and switches GitLab off again.

On a Mac, the address must be `https://host` or `https://host:port`, with a host of only letters, digits, dots and hyphens (no `_`, no IPv6 address), and a token must be at most 512 printable ASCII characters without spaces, `"`, `'` or `\` (GitLab's own tokens always are); any other address or token, or a locked keychain, shows only `Token not saved`. If the keychain is still locked when the plugin starts, the settings show `No token saved.` and the keys `Set token` until you change a GitLab setting or the plugin restarts.

**Place the keys.** Drag the action **Pipelines** onto your main page, next to your own keys, like the VibeTribe live key. It shows the six most urgent pipelines as dots (red failed, amber waiting for a manual step, blue running, calm green, grey canceled) and counts the rest as `+N`. Pressing it opens the second ready-made profile, **VibeTribe Pipelines** (15-key hardware, added on your first press like the first profile); its top-left **Back** key is the **VibeTribe** action and returns you, into the **VibeTribe** profile if the live key sits there. You place the live key yourself; the Claude profile is not changed.

| Key | Short press | Long press (≥ 600 ms) |
|---|---|---|
| **Pipelines** | open the profile **VibeTribe Pipelines** (its `Back` key is the **VibeTribe** action) | – |
| **Pipeline** | open the pipeline; a failed one opens its first failed job. Counts as seen | mark as seen, no jump |

**What it shows.** For every project you added: the main branch, plus your own pipelines in those projects (merge request pipelines as `!42`, scheduled runs apart from pushes). A failed pipeline breathes red until you have seen it and then stays red until a newer pipeline of the same branch is green; while a fix is running it stays red and says so. A manual step is calm amber and does not breathe. Your own green, manual or canceled pipelines go away after an hour, your own red ones when their branch is deleted or their merge request is merged or closed, and otherwise three days after you have **seen** them; a red one you have not seen yet stays. Your own tag pipelines (a release you tagged) show under the tag name and go like your other pipelines; only the branch and merge request check does not apply to them. The status key gets a `CI` row only while GitLab is on, and it never turns the Claude keys red or amber. Pipelines of other people and child pipelines are not shown.

**Warnings.** The live key shows a red frame while the token is missing, rejected or expired, and an amber frame when the data is old or the token runs out within 7 days (the settings show the date). While two or more Claude sessions are breathing, pipeline keys may pause updating for a moment; Claude keys always come first.

**What it requests.** Polling over HTTPS to the address you set, with your token as `Authorization: Bearer`, no redirects, every 30 s while something runs and every 3 min otherwise. The hub has no public address, so webhooks are not an option ([ADR 0013](docs/adr/0013-gitlab-pipelines-as-hub-source.md)). Pressing a key only ever opens an `https` page on that same address.

**Limits.** A GitLab server with a company certificate is not supported yet: the Node.js runtime of Stream Deck does not use the system's certificate store, so the connection fails: no data arrives, the pipeline keys stay empty, the CI row and the live key's frame are red (down), and the settings show `TLS error`. gitlab.com and servers with a public certificate work. VibeTribe cannot start, retry or cancel pipelines.

## How it fits together

<p align="center">
  <img src="docs/readme/architecture.png" alt="Architecture: the reporter and session files feed the hub inside the plugin, which sends key images to the Stream Deck" width="100%">
</p>

A small **reporter** hooks into Claude Code via hooks and a statusline passthrough and reports events to the **hub**, which runs inside the plugin process on `127.0.0.1:43710` – or, if that port is taken, on the first free one of `37710`, `31710`, `25710`; the port it uses is written to `%USERPROFILE%\.vibetribe\port` (on a Mac `~/.vibetribe/port`), where the reporters read it. The hub also reads the session files, Claude Desktop's pins and when you last opened a session there, and asks Anthropic for usage and the list of remote sessions. The pure domain (`core`) decides states, ranking and slots; `render` draws the tiles.

| Package | Job |
|---|---|
| `core` | pure domain, no I/O: states, ranking, slots, breathing |
| `render` | tiles as SVG/PNG, variants `comfortable` and `compact` |
| `protocol` | the shared contracts: event envelope v1 and the port file |
| `reporter` | hook and statusline roles, `setup` for installation |
| `hub` | the hub: ingress, session sources, usage, remote |
| `plugin` | Stream Deck adapter, jump, composition root |

Architecture: ports & adapters, dependencies point inward only (`plugin → render → core`; the plugin also imports `@vibetribe/reporter/setup`, [ADR 0011](docs/adr/0011-setup-from-the-plugin.md)). Decisions are recorded in [`docs/adr/`](docs/adr/).

## Requirements

- Windows 10 or later (tested on Windows 11), optionally WSL2 with any distribution, or macOS 13 or later (tested on macOS 26, Apple silicon)
- Stream Deck app 7.1 or later (tested with 7.6) and a **Stream Deck MK.2**
- Claude Code signed in; on Windows the copy inside Claude Desktop is enough, on a Mac `claude` must be in `~/.local/bin` (the native installer), `~/.claude/local`, `/opt/homebrew/bin` or `/usr/local/bin`. Limits and remote sessions need [one sign-in](#sign-in) of their own, even if you are signed in to Claude Desktop
- For sessions in WSL: Node.js 20 or later inside WSL, on the login `PATH` (`~/.profile`) – older `apt` packages (Ubuntu 22.04: 12, 24.04: 18) are too old
- Only to build from source: Node.js ≥ 24 and pnpm 10.33

> [!NOTE]
> VibeTribe runs on Windows and macOS; Linux is not supported. Remote sessions from other machines still show up – through your account's session list. A Mac with its own Stream Deck runs its own VibeTribe; a Windows deck shows that Mac's sessions as `REM`.

## Install from the Marketplace

1. Install [VibeTribe from the Elgato Marketplace](https://marketplace.elgato.com/product/vibetribe-823b820e-a42b-4b75-8c65-a1045c7053ec) (free), or open the **Marketplace** in the Stream Deck app and search for **VibeTribe**. A new version can take some days to pass Elgato's review; until then, install [from source](#install-from-source) to use it.
2. Drag the action **VibeTribe** from the category of the same name onto your main screen. A press opens the ready-made profile with all the keys, so you don't have to place them one by one. The app may ask you to confirm the profile on that first press. Prefer your own layout? Drag Status, Inbox, 5h, Week, Extra and as many Session slots as you like instead (see [Layout and keys](#layout-and-keys)).
3. Click the VibeTribe key in the Stream Deck app. Under **Claude Code hooks**, click **Set up hooks**. Until you do, the status key shows `Setup`. On a Mac this is the only step: there is no WSL section.
4. Sessions in WSL (Windows only)? Click **Set up in WSL** in the same place (it appears once VibeTribe has found your default WSL distribution). It needs Node.js 20 or later inside WSL; if it is missing or too old, the settings say so. Node.js from nvm or fnm is usually not on that `PATH`; run this in WSL once: `sudo ln -s "$(readlink -f "$(command -v node)")" /usr/local/bin/node`. After an update of VibeTribe, look here again: WSL has its own button, **Update in WSL**.

Your Claude settings stay untouched until that click. Setup adds 15 hook events and a statusline passthrough to `~/.claude/settings.json` – with a backup next to it (`settings.json.vibetribe-<time>.bak`), atomically and idempotently; other entries and your own statusline keep working. It also writes the reporter (`reporter.mjs`) and a copy of Stream Deck's Node.js that runs it (`node-<version>.exe`, about 90 MB) to `%USERPROFILE%\.vibetribe` – on a Mac `node-<version>` in `~/.vibetribe` – because Stream Deck's own Node.js moves with every app update. On a Mac, setup refuses a home folder whose path contains `"`, `$`, `` ` `` or `\` and changes nothing. Claude Code sessions report to VibeTribe as soon as they pick up the new settings; restart a session that stays missing.

After a plugin update the status key may show `Setup` again: click **Update hooks**, then **Update in WSL** if you set up WSL too. Everyone sees this once after updating to version 1.3 or 1.3.3.

**On a Mac** the limits, remote sessions and an optional GitLab token come from your login keychain. VibeTribe never shows a keychain dialog: while the keychain is locked, the limit keys and remote sessions show `Sign in` until you unlock it. A password prompt you see then comes from Claude Code itself, not from VibeTribe.

## Install from source

For development. Run every command in WSL, inside the repo – or natively on a Mac with `corepack pnpm` ([details](docs/development.md#on-a-mac)).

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

On a Mac, skip this step: after step 4, click **Set up hooks** in the key settings, which also copies Stream Deck's Node.js for the hooks.

**3. Build and deploy the plugin**

```bash
pnpm plugin:deploy
```

**4. Quit the Stream Deck app completely and start it again** (on a Mac from the Dock, so it doesn't inherit a terminal's environment).

**5. Place the keys** – drag the actions onto keys, or:

```bash
pnpm profile:layout show  <ProfilesV3>
pnpm profile:layout apply <ProfilesV3> <layout.json> [--write]
```

Without `--write` you only get a preview. `--write` refuses while Stream Deck is running, backs up both manifests and moves other keys to page 2. On a Mac, `show` without a folder reads `~/Library/Application Support/com.elgato.StreamDeck/ProfilesV3`.

<details>
<summary><b>Uninstall</b></summary>

- **Hooks:** click **Remove hooks** (and **Remove from WSL**) in the settings of any VibeTribe key, before you remove the plugin. Without the plugin, in PowerShell: `& (Get-Item "$env:USERPROFILE\.vibetribe\node-*.exe")[0] "$env:USERPROFILE\.vibetribe\reporter.mjs" setup --uninstall`; in WSL: `node ~/.vibetribe/reporter.mjs setup --uninstall`; on a Mac: `~/.vibetribe/node-<version> ~/.vibetribe/reporter.mjs setup --uninstall`. Each removes only VibeTribe's own entries and restores your previous statusline.
- **Files:** removing the hooks leaves the reporter, the Node.js copy and the token in place. Delete `%USERPROFILE%\.vibetribe` (and `~/.vibetribe` in WSL or on a Mac) afterwards if you want them gone. On a Mac, **Remove token** deletes the GitLab token from the keychain.
- **Plugin:** uninstall it in the Stream Deck app. From source: with the app closed, delete `%APPDATA%\Elgato\StreamDeck\Plugins\dev.h2k.vibetribe.sdPlugin` (on a Mac `~/Library/Application Support/com.elgato.StreamDeck/Plugins/dev.h2k.vibetribe.sdPlugin`); optionally `%USERPROFILE%\.vibetribe` and `%APPDATA%\vibetribe` (on a Mac `~/.vibetribe` and `~/Library/Application Support/vibetribe`).
- **Profile layout:** restore from the `.bak` files or your own backup.

</details>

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

## Privacy and security

<table>
<tr>
<td width="50%" valign="top">

**What is read**

- Hook events: event name, time, tool name, session id, working directory – **never prompt text**
- Statusline: only the limit values
- Session files of live processes
- Claude Desktop: the order of pinned sessions from its config, and when you last opened a waiting session (`lastFocusedAt`) – nothing else from those files
- The OAuth token, read-only – VibeTribe never refreshes it itself; on a Mac from the login keychain, only while it is unlocked

</td>
<td width="50%" valign="top">

**What leaves the machine**

- `GET /api/oauth/usage` – every 5 min
- `GET /v1/code/sessions` – every 20 s
- both over HTTPS to `api.anthropic.com`, no redirects
- token refresh: when the token has expired, at most once an hour, your own `claude` CLI runs `claude -p /cost` (no model call) and renews its credentials
- only when you run them: `pnpm drift` makes one GET to each of the two endpoints; `pnpm e2e:live --spend-tokens` starts one short Claude session on Haiku (capped at $0.05)
- only if you switch on [GitLab pipelines](#gitlab-pipelines-optional): read-only REST calls over HTTPS to the one address you set, with your own token, no redirects; the token is stored encrypted with Windows DPAPI, on a Mac in the login keychain
- nothing else: no telemetry, no prompts, no content

</td>
</tr>
</table>

**What is written:** only your click in the key settings changes `~/.claude/settings.json` (see [Install from the Marketplace](#install-from-the-marketplace)) and adds the plugin to [opencode](#opencode-optional). On its own, the plugin writes only to its folders: the token and the port file in `%USERPROFILE%\.vibetribe`, logs and caches in `%APPDATA%\vibetribe` (on a Mac `~/.vibetribe`, where a press on `Sign in` also writes `sign-in.command`, and `~/Library/Application Support/vibetribe`). On a Mac it writes to the keychain only when you save or remove a GitLab token.

The hub listens on `127.0.0.1` only, rejects browser requests and requires a bearer token for write endpoints (32 random bytes, readable by the owner only). Hooks fail open: they never make Claude Code fail – the reporter gives up after 300 ms (hook timeout 2 s).

## Limitations

- Windows (with optional WSL) and macOS; no Linux. On a Mac, VibeTribe shows only that Mac's sessions and remote ones; it does not forward them to a Windows deck.
- Usage, the session list and Claude Desktop's own files are **undocumented** and may break at any time (Claude Desktop already moved its data folder once). The deck shows outages calmly as `As of 14:32`, `Sign in` or `Offline`; the hub checks its local assumptions every hour and logs a `drift:` line when one breaks. From source, run `pnpm drift` after updates of Claude Desktop, Claude Code, Windows, WSL or macOS.
- Remote sessions are coarser: no tool name, no background jobs, no distinction between approval and question, up to 20 s delay. Once you have read a remote turn, it no longer counts as waiting – unless Claude is still running; then it stays loud.
- The remote list rarely marks a turn as read, so a remote `Input` also goes calm once you have pressed its slot or landed on it from the Inbox, and stays calm until the session has something new. While Claude is still running, it stays `Input` after you look at it: that is usually a real approval request. Opening a remote session only in Claude Desktop or on claude.ai isn't detected, and after a plugin restart it shows `Input` again until you look at it again from the deck.
- Pins only work for sessions in Claude Desktop's Code tab; pinned remote or cloud sessions are not read.
- A session that is already open in Claude Desktop when it finishes stays `Done` until you jump to it from the deck or click another session and back.
- `Done` of local sessions, opencode's included, is lost on a plugin restart (remote `Done` comes back, because the remote list reports unread sessions); background jobs are kept.
- Non-Latin titles (e.g. Japanese) are missing from the tile font.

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

## Troubleshooting

| You see | What it means | What to do |
|---|---|---|
| The VibeTribe actions don't appear | The Stream Deck app hasn't loaded the plugin | Quit the app completely (tray icon too) and start it again – `streamdeck://plugins/restart/…` doesn't work outside developer mode |
| `Port in use` on the status key | None of the four ports (43710, 37710, 31710, 25710) is free – e.g. WSL's mirrored networking reserves a moving block of ports, or a standalone `hub.mjs` runs | The plugin retries every 5 s on its own. `pnpm drift` shows which ports are blocked; stop the other process if there is one |
| Pins or "opened in Claude Desktop" stopped working | Claude Desktop changed its files with an update | `plugin.log` has a `drift:` line naming what moved; please open an issue. From source, `pnpm drift` checks every assumption |
| An alert triangle on the VibeTribe key | No ready-made profile for this device (it exists for 15-key Stream Deck hardware only), or the request could not be sent | Place the keys yourself; `plugin.log` names the reason |
| A red or amber frame on the VibeTribe key | Same problem the status key reports (red: `Setup`, `Port in use`, a source that is down; amber: stale data) | Open the ready-made profile and read the status key |
| `Setup` on the status key | Claude Code's hooks are not set up yet, or they are older than the plugin, on Windows, in WSL or on your Mac | Click a VibeTribe key in the Stream Deck app, then **Set up hooks** or **Update hooks**; if it stays, **Update in WSL** |
| `No token` on the status key | The plugin could not create `%USERPROFILE%\.vibetribe\token` (on a Mac `~/.vibetribe/token`) | See `plugin.log`; check that the folder is writable |
| `Sign in` on the limit keys or the status key | The Claude login is missing or expired; on a Mac also a locked keychain | Press a limit key and confirm in the browser ([Sign in](#sign-in)). If it keeps coming back, VibeTribe finds no `claude.exe` and can't renew the login ([Sign in](#sign-in) lists where it looks). On a Mac, unlock the keychain and check that `claude` is in one of the folders [Sign in](#sign-in) lists |
| `Login 2d` in amber on 5h and Week | The login runs out in that time | Press the key and sign in again ([Sign in](#sign-in)) |
| `As of 14:32` | The last usage data is older than 15 min | Usually temporary; short-press the key to refresh (at most every 120 s) |
| A slot shows `No link` | The session has no deep link (e.g. CLI in a terminal) | Expected – only sessions Claude Desktop or opencode Desktop knows can be opened, and opencode sessions in WSL once the web client's address is set ([opencode](#opencode-optional)). The press still marks the session seen |
| `GitLab off` on a pipeline key | The switch **GitLab pipelines** is off | Turn it on in the settings of any VibeTribe key ([GitLab pipelines](#gitlab-pipelines-optional)). **Remove token** also switches it off |
| `Set token` on the pipeline keys | No token is saved, GitLab rejected it, or the saved one was bound to another address; on a Mac also a keychain that was locked when the plugin started | Save a token with the scope `read_api`. If the keys show `Set token` again right after saving, the token lacks `read_api` or has expired: create a new one. On a Mac, after unlocking, change a GitLab setting or restart the plugin |
| `Not found` on a pipeline key | GitLab does not know that project for your token (renamed, moved, or no access) | Remove it in the settings and add it again with its current path. The other projects keep running |
| `As of 14:32` on a pipeline key | The last GitLab data is older than 5 min (network, 5xx, or GitLab asks for a slower pace) | Usually temporary; VibeTribe retries with growing pauses, up to 10 min. The live key has an amber frame meanwhile |
| Amber frame on the pipeline live key, a date in the settings | The token runs out in less than 7 days | Create a new token and save it |
| The pipeline keys stay empty and the settings show `TLS error` | The GitLab server's certificate (often a company certificate) is not trusted by Stream Deck's Node.js ([limits](#gitlab-pipelines-optional)) | Not solvable in the plugin yet |
| Pipeline keys pause for a moment while several Claude sessions breathe | Claude keys have first claim on the frame budget | Expected; they catch up |
| Sessions from WSL are missing | WSL is not set up, or your sessions run in another distribution | Click **Set up in WSL**; VibeTribe follows your default distribution (`wsl -l -v`, marked `*`), or set `VIBETRIBE_WSL_DISTRO` |
| opencode sessions are missing | opencode hasn't loaded VibeTribe's plugin yet, or it is opencode 1 | Set up or update the hooks where opencode runs (for WSL: **Set up in WSL** or **Update in WSL**). Then restart opencode with its background server ([opencode](#opencode-optional)) and send something |

Hold the status key to open the debug page at `http://127.0.0.1:<port>/debug` (the port is in `%USERPROFILE%\.vibetribe\port`, on a Mac `~/.vibetribe/port`, usually `43710`); logs are in `%APPDATA%\vibetribe\logs\`, on a Mac in `~/Library/Application Support/vibetribe/logs/`.

## Roadmap

- [x] Release package via `pnpm plugin:pack` (`streamdeck pack`)
- [x] [Stream Deck Marketplace listing](https://marketplace.elgato.com/product/vibetribe-823b820e-a42b-4b75-8c65-a1045c7053ec) (1.0.1, 1.1, 1.2, 1.3)
- [x] GitLab pipelines (optional) and the API Credits key
- [x] Marketplace release 1.1 with both
- [x] macOS as a second platform, with its own Stream Deck
- [x] Marketplace release 1.2 with macOS
- [x] opencode sessions
- [x] Marketplace release 1.3 with opencode

## Development

```bash
pnpm check            # Biome + strict TypeScript + vitest (same as CI)
pnpm gallery          # PNG gallery of every tile in out/gallery/
pnpm plugin:headless  # hub + deck without a Stream Deck (port 43799)
pnpm hub:simulate packages/hub/fixtures/scenarios/five-waiting.jsonl
pnpm deck:render <scenario> --after <ms> [--variant compact]
pnpm drift            # read-only check of every undocumented interface on this machine (WSL or Mac)
pnpm e2e:live --spend-tokens  # one real Claude turn on Haiku against the running hub (opt-in)
```

In headless mode you press keys via stdin (`press mk2:1:0`, `long mk2:1:0`); a mirror of the deck is at `/debug/keys`. More: [spec](docs/superpowers/specs/2026-10-10-vibetribe-design.md) · [ADRs](docs/adr/) · [design handoff](docs/design/handoff-2026-10-13/HANDOFF.md) · [command reference](docs/development.md). The spec, design notes and research are in German.

Work is test-driven with Conventional Commits; `pnpm check` must pass before every commit.

<p align="center">
  <img src="docs/readme/elder.jpg" alt="A caveman by the fire stares at a glowing stone tablet with a grid of colored keys, one of them lit up" width="100%">
</p>

<p align="center"><sub>Ancient technology. Still the best way to know who needs you.</sub></p>

## Support the project

VibeTribe is free and open source. If it helps you, you can [buy me a coffee on Ko-fi](https://ko-fi.com/h2kdev). Tips are voluntary and unlock nothing extra.

<p align="center">
  <a href="https://ko-fi.com/h2kdev"><img src="https://storage.ko-fi.com/cdn/kofi6.png?v=6" alt="Buy me a coffee on Ko-fi" height="56"></a>
</p>

## Acknowledgements

Designed and built together with [Claude Code](https://claude.com/claude-code).

## License

[MIT](LICENSE), except the Stream Deck device in `docs/readme/hero.png` and `docs/readme/deck.png`: that photo is Elgato's, from its press kit, and isn't covered by this licence.

<sub>VibeTribe is an independent project and is not affiliated with, endorsed or sponsored by Anthropic, Elgato or GitLab. Claude and Claude Code are trademarks of Anthropic; Stream Deck is a trademark of Corsair Memory, Inc.; GITLAB is a trademark of GitLab Inc. in the United States and other countries and regions.</sub>
