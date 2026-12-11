# 0015: opencode sessions through a plugin inside opencode

- Status: accepted (2026-12-10), partly superseded by 0016; extends 0001, 0002 and 0011

## Context
- The user also works with opencode and wants its sessions on the same keys.
- opencode (checked with v2.5.1) has no hooks that start a process, but loads JavaScript plugins that receive its event stream. One background process serves all sessions, and it reports no end of a session when a window closes.
- opencode Desktop opens a session through `opencode://session/<id>` (from its source; it looks on its own server first).

## Decision
- **A plugin file:** setup writes `~/.config/opencode/plugins/vibetribe.js` where `~/.config/opencode` or `~/.local/share/opencode` exists, with the same click that sets up the hooks; Remove deletes it. The reporter bundle carries its text. It posts to `/v1/opencode` with the hub's token and port file, and fails silently.
- **Data:** ids, tool names, error codes, the session's title and folder. The event stream also carries message texts; `OpencodeTracker` never reads them.
- **One reporter per process:** opencode loads the plugin once per project and gives each copy all events; only the first attached copy reports.
- **Subagents:** their turns are silent, their permissions and questions show on the main session.
- **End of a session:** it leaves when deleted or archived, 35 s after its process stopped reporting (it does so every 10 s), or after 30 min in which nothing ran, waited or stood unseen. Time the computer slept does not count as silence.
- **Hub restart:** the regular sign of life lists running turns and open requests; the hub applies it only to sessions it does not know.
- **A host of its own** (`opencode:<host>`): the scan of Claude Code's session files ends every session of its host that it does not list.
- **Badge `OC`** for every opencode session, wherever it runs. No jump for sessions in WSL.
- **opencode 2 only.** Under opencode 1 the file should load as a plugin that does nothing; this was not tried.

## Alternatives
- **Reading opencode's database:** undocumented, large, and holds the conversations. Rejected.
- **Connecting to opencode's server:** the port is random and a password protects it. Rejected.

## Consequences
- Every change of the opencode plugin changes the reporter bundle, so all users see "Update hooks", with or without opencode.
- In WSL, setup does not notice that opencode was installed after VibeTribe; setting up again installs the plugin.
- Finished sessions that nobody looked at are gone after a restart of the hub.
- The 5-hour and weekly limits stay Claude's alone.
- Tested against v2.5.1 in WSL with a fake model, and on Windows with opencode Desktop 2.5.1, including the jump. macOS was not tried yet.
