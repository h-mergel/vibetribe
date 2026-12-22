<p align="center">
  <img src="docs/readme/hero.png" alt="VibeTribe's ready-made profile on a Stream Deck MK.2: Back, inbox, limits, status and one session key in each of the nine states" width="100%">
</p>

<p align="center">
  <b>Who needs you, for how long – one press takes you there.</b><br>
  A Stream Deck plugin for all your Claude Code and opencode sessions, plus your 5-hour limit, weekly limit and extra usage.<br>
  The VibeTribe family: <b>VibeTribe Code</b> (this plugin: Claude Code and opencode sessions, limits) and <b>VibeTribe CI</b> (GitLab pipelines, <a href="packages/plugin-ci/README.md">own plugin</a>).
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
- **opencode too:** sessions of opencode 2 show on the same keys ([opencode](#opencode)).
- **Calm until you're needed:** only sessions that need you get a thick frame and a tint. A new request breathes for its first 30 s, then pulses briefly once a minute – never more than two keys at once.
- **One press takes you there:** press a slot to open its session in Claude Desktop; the inbox key cycles through everything that's waiting. Opening a session in Claude Desktop yourself counts as seen too.
- **Your pins first:** sessions pinned in Claude Desktop's sidebar keep their keys (switchable).
- **Limits at a glance:** 5-hour and weekly limits with a pace marker, extra usage against your monthly cap.
- **Local:** the plugin is its own hub. No telemetry, no prompts, no separate service.

## Install from the Marketplace

You need the Stream Deck app 7.1 or later, a **Stream Deck MK.2**, Windows 10 or later (WSL2 optional) or macOS 13 or later, and Claude Code signed in.

<p align="center">
  <img src="docs/readme/setup.png" alt="Three setup steps – install VibeTribe, click any VibeTribe key, click Set up – above a drawing of the key settings in the Stream Deck app" width="100%">
</p>

1. Install [VibeTribe from the Elgato Marketplace](https://marketplace.elgato.com/product/vibetribe-823b820e-a42b-4b75-8c65-a1045c7053ec) (free). A new version can take some days to pass Elgato's review; until then, [build it from source](docs/development.md#install-from-source).
2. Drag the action **VibeTribe** onto your main screen. A press opens the ready-made profile with all the keys; the app may ask you to confirm it the first time.
3. Click the key in the Stream Deck app and then **Set up** under **Windows** (on a Mac: **This Mac**). It sets up Claude Code and, if it is there, opencode. Until you click, the status key shows `Setup`.
4. Sessions in WSL? Click **Set up in WSL** in the same place. It needs Node.js 20 or later inside WSL ([details](docs/guide.md#setup-in-detail)).
5. If a limit key shows `Sign in`, press it once ([Sign in](#sign-in)).

Your Claude settings stay untouched until you click. **What setup changes:**

- `~/.claude/settings.json` gets 15 hook events and a statusline passthrough, with a backup next to it. Your other entries and your own statusline keep working.
- `.vibetribe` in your user folder gets the reporter and, on Windows and Mac, a copy of Stream Deck's Node.js that runs it (about 90 MB).
- opencode, if it is there, gets the plugin `~/.config/opencode/plugins/vibetribe.js`.

**Remove** in the same place takes the entries out again ([details](docs/guide.md#setup-in-detail), [uninstall](docs/guide.md#uninstall)). Restart a session that stays missing. After a plugin update, `Setup` may come back: click **Update**.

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

The ready-made profile needs 15-key Stream Deck hardware; see [The keys](#the-keys).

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

The origin is always in the bottom right: `WIN`, `WSL`, `MAC` or `REM`; for an [opencode](#opencode) session it stands in a light box. Waiting time reads `42 s`, `3 min`, `1:05 h`, `12 h`.

## The keys

<p align="center">
  <img src="docs/readme/deck.png" alt="A Stream Deck MK.2 with the ready-made profile, labelled: Back, inbox, limits, status, sessions that need you, and calm sessions" width="100%">
</p>

| Key | Short press | Long press (≥ 600 ms) |
|---|---|---|
| **VibeTribe** | open the ready-made profile; as `Back` inside it, return to the previous profile | – |
| **Slot** | open the session in Claude Desktop | mark as seen |
| **Inbox** | jump to the most urgent session, again within 5 s for the next | acknowledge all `Done` |
| **5h / Week** | refresh the limit, or sign in while it shows `Sign in` or `Login 2d` | sign in while it shows `Sign in` or `Login 2d` |
| **Extra** | open `claude.ai/settings/usage`, or sign in while it shows `Sign in` | sign in while it shows `Sign in` |
| **Status** | show all sources for 5 s | open the debug page |
| **API Credits** | open `platform.claude.com/dashboard` | – |

A session keeps its slot until it ends or one that needs you takes its place. The inbox shows `+N` for sessions that need you but have no key. Prefer your own layout? Place the keys anywhere, with as many slots as you like. Details: [keys and layout](docs/guide.md#keys-and-layout).

## opencode

VibeTribe also shows the sessions of [opencode](https://opencode.ai) 2, their origin in a light box. Start opencode once, click **Set up** or **Update** in the key settings, then restart opencode with its background server. A press opens the session in opencode Desktop; for sessions in WSL, enter the address of opencode's web client in the key settings. More: [opencode in the guide](docs/guide.md#opencode).

## VibeTribe CI

GitLab™ pipelines have their own plugin, **VibeTribe CI**: one key per pipeline, red until a newer one is green, one press opens the first failed job. It runs without VibeTribe Code; if you use both, update VibeTribe Code to 2.0 first (until it is in the Marketplace, [from source](docs/development.md#install-from-source)). Setup, moving over from VibeTribe 1.x, privacy and troubleshooting: [VibeTribe CI](packages/plugin-ci/README.md).

## Sign in

The limit keys and remote sessions need Claude Code's own login; being signed in to Claude Desktop isn't enough. While a limit key shows `Sign in`, press it: a console window opens with `claude auth login` (on a Mac, a Terminal window). Confirm in the browser; if the window asks for a code, paste the one the browser shows. The limits return within half a minute. In the last three days of a login the 5h and Week keys show `Login 3d` in amber, and a press signs in again right away.

**The key opened this page instead?** Then VibeTribe found no `claude`. Install Claude Code and press the key again (on a Mac, restart the Stream Deck app first). It looks in these places:

- **Windows:** the `PATH`, `%USERPROFILE%\.local\bin`, then the copy inside Claude Desktop. Claude Code only in WSL or only from npm isn't enough.
- **Mac:** `~/.local/bin`, `~/.claude/local`, `/opt/homebrew/bin`, `/usr/local/bin`. `Sign in` also appears while your keychain is locked.

How the login is renewed: [Sign in in the guide](docs/guide.md#sign-in).

## Architecture

### From a session to a key

<p align="center">
  <img src="docs/readme/architecture.svg" alt="Data flow: Claude Code and opencode report through the reporter to the hub in VibeTribe Code, which also reads Claude's files and the Anthropic account; core decides, render draws, deck sends the tiles to the Stream Deck. In VibeTribe CI, pipelines polls GitLab, then render and deck follow" width="100%">
</p>

1. **Report:** Claude Code runs a small program, the **reporter**, at certain moments (hooks: a tool starts, a permission is needed, a turn ends) and for its statusline. opencode loads a plugin that does the same job. Both send short events to the hub, never prompts.
2. **Collect:** the **hub** runs inside the plugin process and listens on `127.0.0.1` only. It adds what no hook tells it: session files, Claude Desktop's pins, your limits and the list of remote sessions.
3. **Decide:** **core** turns all of it into states, a ranking and stable slots. It does no I/O and gets the time as a parameter, so every rule is testable.
4. **Draw:** **render** makes an SVG tile per key, and **deck** sends it to the Stream Deck within a frame budget (10 per second by default).

VibeTribe CI is shorter: **pipelines** polls GitLab and decides what is red, then the same `render` and `deck` take over. It needs no hub, because nothing reports to it.

### The packages

<p align="center">
  <img src="docs/readme/packages.svg" alt="Package diagram: VibeTribe Code (plugin-code, hub, reporter/setup, protocol, render/sessions, core) and VibeTribe CI (plugin-ci, pipelines, render/pipelines) side by side, both on the shared packages deck, render and infra; arrows point only downward" width="100%">
</p>

| | Package | Job |
|---|---|---|
| **Code** | `plugin-code` | the plugin itself: wires everything, handles key presses, opens sessions, holds the settings page |
| | `hub` | collects events, session files, limits and remote sessions into one state |
| | `core` | the session rules: states, ranking, slots; no I/O |
| | `reporter` | runs in Claude Code's hooks and statusline and in opencode; also installs itself (`setup`) |
| | `protocol` | the contract between reporter and hub: event format and port file |
| **CI** | `plugin-ci` | the plugin itself: wires everything, keeps the GitLab token and settings |
| | `pipelines` | the GitLab client and the pipeline rules: health, ranking, slots |
| **Shared** | `render` | tiles as SVG; shared building blocks plus one family per plugin (`sessions`, `pipelines`) |
| | `deck` | everything about keys: frame budget, breathing, key bookkeeping, device table, Stream Deck SDK |
| | `infra` | Node helpers for files, logs and processes |

Three rules keep it that way, and a test enforces the imports:

- **Dependencies point inward.** The rules know nothing about Stream Deck, HTTP or files; everything external sits behind a narrow interface (ports and adapters).
- **The plugins never import each other.** What both need lives in a shared package.
- **One place wires.** Each plugin has a single composition root; no framework, no singletons.

The reasons are recorded as [decisions](docs/adr/), for example [why two plugins](docs/adr/0020-two-plugins-split-by-job.md).

## Privacy and security

<table>
<tr>
<td width="50%" valign="top">

**What is read**

- Hook events: event name, time, tool name, session id, working directory – **never prompt text**
- Statusline: only the limit values
- opencode: state, tool names, session title and working folder – never prompts or content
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
- nothing else: no telemetry, no prompts, no content

</td>
</tr>
</table>

**What is written:** only your click in the key settings [changes Claude Code and opencode](#install-from-the-marketplace). On its own, the plugin writes only to its own folders (`%USERPROFILE%\.vibetribe` and `%APPDATA%\vibetribe`; on a Mac `~/.vibetribe` and `~/Library/Application Support/vibetribe`), never to the keychain.

The hub listens on `127.0.0.1` only, rejects browser requests and requires a bearer token for write endpoints (32 random bytes, readable by the owner only). Hooks fail open: they never make Claude Code fail – the reporter gives up after 300 ms (hook timeout 2 s).

What VibeTribe CI requests and stores: [its own page](packages/plugin-ci/README.md#requests-token-and-privacy).

## Good to know

- **Undocumented sources:** usage, the session list and Claude Desktop's files are undocumented and may break at any time. The deck then shows it calmly as `As of 14:32`, `Sign in` or `Offline`.
- **Remote sessions are coarser:** no tool name, up to 20 s delay, and no difference between an approval and a question.
- **Linux isn't supported** as the machine with the Stream Deck.

Something looks wrong? The status key names the problem, and the guide has [troubleshooting](docs/guide.md#troubleshooting), [settings](docs/guide.md#settings), [all limitations](docs/guide.md#limitations) and [uninstall](docs/guide.md#uninstall): click **Remove** in the key settings before you remove the plugin.

## Development

```bash
pnpm install
pnpm check            # Biome, strict TypeScript and vitest, like CI
pnpm gallery          # every tile as PNG in out/gallery/
pnpm plugin:headless  # VibeTribe Code without a Stream Deck
```

[Install from source, all commands, debugging and adding a device](docs/development.md) · [decisions](docs/adr/) · [spec](docs/superpowers/specs/2026-10-10-vibetribe-design.md) and [design handoff](docs/design/handoff-2026-10-13/HANDOFF.md) (German)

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

<sub>VibeTribe is an independent project and is not affiliated with, endorsed or sponsored by Anthropic, Elgato, GitLab or the makers of opencode. Claude and Claude Code are trademarks of Anthropic; Stream Deck is a trademark of Corsair Memory, Inc.; GITLAB is a trademark of GitLab Inc. in the United States and other countries and regions.</sub>
