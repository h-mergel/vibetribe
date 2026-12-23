# 0022: What was seen of remote sessions survives restarts

- Status: accepted (2026-12-23); replaces "the memory lives only in RAM" in 0012

## Context
- The remote list reports `unread = true` for nearly every session, so the hub itself remembers what the user has seen. That memory was in RAM only.
- Stream Deck ends plugins whose socket doesn't answer for a few seconds, all of them at once, when the machine is overloaded. On 2026-12-22 the plugin started more than 20 times, and each start turned every seen remote session into `Done` again.
- An outage of the list beyond the no-signal removal (210 s, e.g. standby) dropped the memory of seen turns in the same way.

## Decision
- Seen turns and looked-at questions are saved in `remote-seen.json` in the data folder: session id, kind and `last_event_at`, no titles, at most 200 entries. It is written by the same rules as `background.json` (`keepFile`).
- After a restart or such an outage, nobody observed whether the session worked in between. There a changed `last_event_at` alone makes a new turn; an unchanged one stays seen. From the first listing on, the usual evidence is required again.

## Alternatives
- **Saving in `background.json`:** that file expires after 6 h and holds local jobs. Rejected, as in 0012.
- **Keep a changed `last_event_at` quiet after a gap too:** a turn that finished while the plugin was away would never show. Rejected.
- **Saving entries without `last_event_at`:** nothing could tell a new turn from the seen one. Rejected.

## Consequences
- `last_event_at` moving without a new turn during a gap raises a seen session once; the error is on the loud side.
- A session missing from working listings (disconnected) is no gap: if it comes back with a changed `last_event_at` without having been seen working, it stays calm, as before.
- Each start renews the 24 h for which unlisted sessions are remembered; the 200 entries bound the file.
- Local sessions are unchanged: their `Done` is still lost with a restart.
