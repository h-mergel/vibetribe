# VibeTribe Code – Marketplace listing

Texts for the Elgato Maker Console (organisation **h2k.dev**, price: free). The long description may have at most 4000 characters there. Media: `pnpm plugin:pack` writes the thumbnail, the gallery images and the app icon to `dist/dev.h2k.vibetribe/marketplace/`.

## Name

VibeTribe Code

## Short description

All your Claude Code and opencode sessions on one deck: who needs you, for how long – one press takes you there.

## Long description

Running several Claude Code or opencode sessions at once? VibeTribe shows each one on its own key: whether it waits for your approval, has a question, hit an error or is done – and for how long. One press opens the session in Claude Desktop or opencode Desktop; the inbox key cycles through everything that is waiting.

- Sessions from Windows, WSL or your Mac, the Code tab in Claude Desktop and Remote Control sessions on other machines
- opencode 2 sessions on the same keys, with their origin in a light box; not yet tested on a Mac; in WSL they open in the web client at your address
- Calm until you are needed: only sessions that need you get a thick frame
- One live key for your main screen: a circle of dots shows how many are waiting; a press opens the ready-made VibeTribe profile
- Your 5-hour limit and weekly limit with a pace marker, and extra usage against your monthly cap
- Every state in color, shape and word
- An API Credits key that opens your credit balance in the Claude platform dashboard
- Local: the plugin is its own hub on 127.0.0.1. No telemetry, no prompts leave your machine

**Part of the VibeTribe family.** GitLab pipelines now have a plugin of their own, VibeTribe CI: https://github.com/h-mergel/vibetribe

**Setup:** after installing, drag the VibeTribe key onto your main screen, click it in the Stream Deck app and choose "Set up". Your Claude settings stay untouched until that click, and installing never switches your profile.

**What VibeTribe Code reads and changes**

- Reads Claude Code's local session files and hook events (event names, times, tool names, working folder – never your prompts or code). From Claude Desktop it reads the list of pinned sessions and, from its session files, when you last opened a session.
- Reads your Claude Code login (OAuth token; on a Mac from the login keychain, only while it is unlocked, never with a dialog) to ask Anthropic for your usage limits and your list of remote sessions; it never stores the token. When the login has expired, it may run your own `claude` CLI (`claude -p /cost`, no model call) so Claude Code refreshes its login.
- On your click only: adds its hooks and a statusline passthrough to `~/.claude/settings.json` (with a backup) and writes its reporter plus a copy of Stream Deck's Node.js (about 90 MB) to `%USERPROFILE%\.vibetribe` (on a Mac `~/.vibetribe`). "Remove" takes the hooks out again; delete that folder to remove the files too.
- If opencode is installed, the same click adds a small plugin to it (`~/.config/opencode/plugins/vibetribe.js`); "Remove" deletes it. It reports state, tool names, title and working folder – never prompts or code.
- Runs a small HTTP server on 127.0.0.1 only, protected by a token.
- Uses undocumented interfaces of Claude Code and Claude Desktop; an update of either can break parts of VibeTribe until it is updated.

**Requirements:** Windows 10 or later or macOS 13 or later, Stream Deck app 7.1 or later, a Stream Deck MK.2 (other models work, but are not designed for), Claude Code; limits and remote sessions need a sign-in through the `claude` CLI (on Windows the copy inside Claude Desktop is enough). Sessions in WSL need Node.js 20 or later inside WSL. On a Mac, VibeTribe finds `claude` in `~/.local/bin`, `~/.claude/local`, `/opt/homebrew/bin` or `/usr/local/bin`.

VibeTribe is an independent open-source project (MIT) and is not affiliated with, endorsed or sponsored by Anthropic, or the makers of opencode. Claude and Claude Code are trademarks of Anthropic.

## Links

- Website: https://github.com/h-mergel/vibetribe
- Support: https://github.com/h-mergel/vibetribe/issues
- Additional link, "Buy me a coffee": https://ko-fi.com/h2kdev

## Category

Developer Tools

## Platform

Windows and macOS.

## Release notes 2.0.0.0

- GitLab pipelines have their own plugin now: VibeTribe CI (https://github.com/h-mergel/vibetribe). VibeTribe is now called VibeTribe Code and is all about your Claude Code and opencode sessions, limits and extra usage.
- Placed Pipelines and Pipeline keys stop working after this update. Delete them in the Stream Deck app and place the VibeTribe CI keys instead, or use the VibeTribe CI profile.
- Using GitLab pipelines? Update to VibeTribe Code 2.0 first, then install VibeTribe CI. It reuses your GitLab address and projects and the stored token, so there is nothing to enter twice.
- Using both? Stream Deck's own Switch Profile action (Navigation) with the target "VibeTribe" brings you back from VibeTribe CI to the VibeTribe profile. The old profile "VibeTribe Pipelines" can be deleted in the Stream Deck app.
- New: opencode sessions in WSL open in opencode's web client. Enter its address (for example `http://localhost:4096`) under "opencode web address (WSL)" in the key settings.
- New: the key settings show Claude Code and opencode on a line each, for Windows, the Mac and WSL, so you see what one click sets up. The buttons are now called "Set up", "Update" and "Remove".
- New: a press on a session key that has no link to open marks the session as seen, so its Done no longer waits for a long press.
- New: the Back key of the profile shows a return arrow (up, then left).
- Fixed: the inbox key no longer skips a waiting session when you press it quickly.
- Fixed: a session no longer stays on Working after a quick Esc, and Done no longer disappears while a subagent works in the background.
- Fixed: an idle terminal session no longer replaces newer limits with old ones.
- Fixed: remote sessions you have already seen no longer turn back to Done when the plugin restarts or the PC wakes from standby.
- After this update the status key shows "Setup" once. Open the key settings and click "Update"; if you set up WSL too, then click "Update in WSL". If you use opencode, restart it afterwards, its background server too.
- Not installing VibeTribe CI? The files from earlier versions stay where they were: the token (`%USERPROFILE%\.vibetribe\gitlab-token` on Windows, the login-keychain item `dev.h2k.vibetribe.gitlab` on a Mac) and `pipelines.json` and `gitlab-settings.json` in `%APPDATA%\vibetribe` (`~/Library/Application Support/vibetribe` on a Mac). Delete them if you want them gone.

## Release notes 1.3.3.0

- Sign-in on Windows now works with Claude Desktop alone: VibeTribe also finds the `claude` that Claude Desktop brings along, so a press on "Sign in" opens the login window instead of the instructions.
- opencode in WSL: sessions now show when opencode runs as a background service, for example with a web client.
- The status key shows "Setup" also when the hooks in WSL are older than the plugin.
- New word "Compact": when Claude compacts the conversation of an idle session in the background, its key says "Compact" in grey instead of "Idle". Nothing to do; it goes away with your next message.
- After this update the status key shows "Setup" once. Open the key settings and click "Update hooks"; if you set up WSL too, then click "Update in WSL". If you use opencode, restart it afterwards, its background server too.

## Release notes 1.3.2.0

- New word "Compact": when Claude compacts the conversation of an idle session in the background, its key says "Compact" in grey instead of "Idle". Nothing to do: Claude is not working there, and the word goes away with your next message. It also stays when Stream Deck restarts the plugin, for example after you unlock Windows.
- No "Update hooks" needed.

## Release notes 1.3.1.0

- A session no longer stays on "Working" after Claude compacts the conversation at the end of a turn. No "Update hooks" needed.

## Release notes 1.3.0.0

- opencode: sessions of opencode 2 now show next to your Claude Code sessions, with working, approval, question, done and error; one press opens the session in opencode Desktop. Their `WIN`, `WSL` or `MAC` stands in a light box. Sessions in WSL show too, but cannot be opened from the deck yet.
- After this update the status key shows "Setup" once, also if you don't use opencode. Open the key settings and click "Update hooks"; if opencode is installed, this adds VibeTribe's plugin to it. Restart opencode afterwards.
- GitLab pipelines: a pipeline key no longer stays empty or out of date while several Claude sessions wait for you.

## Release notes 1.2.0.0

- macOS: VibeTribe now runs on a Mac (macOS 13 or later) with its own Stream Deck. Sessions of this Mac show `MAC`; one press opens a Claude Desktop session; limits, extra usage and remote sessions use Claude Code's login from your keychain; "Set up hooks" in the key settings is the only setup step; "Sign in" opens Terminal with `claude auth login`; GitLab pipelines keep their token in the login keychain.
- macOS: VibeTribe never shows a keychain dialog. While your keychain is locked, the limit keys and remote sessions show "Sign in" until you unlock it; a password prompt you see then comes from Claude Code itself.
- Windows: after this update the status key shows "Setup" once. Open the key settings and click "Update hooks"; nothing else changes.
- GitLab pipelines: the switch, address and projects survive when Stream Deck loses its settings (VibeTribe keeps a copy in its own folder, never the token), and the key settings name each project's default branch again after a restart.

## Release notes 1.1.0.0

- GitLab pipelines (optional, off by default): a Pipelines live key for your main screen and a second ready-made profile with one key per pipeline: the main branch of every project you add, plus your own branch, merge request and tag pipelines. A failed pipeline breathes red until you have seen it and stays red until a newer one is green; a press opens its first failed job.
- New key API Credits: opens the Claude platform dashboard, where your API credit balance is shown.
- Keys that show "Sign in" open the Claude Code login window directly; the 5h and Week keys warn three days before the login runs out.

## Release notes 1.0.1.0

First Marketplace release: a live key for your main screen that shows who is waiting, a ready-made profile with only VibeTribe keys behind it and a Back key, sign-in help on keys that show "Sign in", set up Claude Code's hooks from the key settings, sessions from WSL with one more click.
