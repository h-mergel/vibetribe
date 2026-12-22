# 0021: A newer status time in the same session file ends a turn

- Status: accepted (2026-12-22); extends 0004

## Context
Esc fires no hook, so an interrupted turn ends only through the session file going from `busy` to `idle` (0004). When a prompt and Esc both fall between two scans, both reads say `idle`: no transition is observed, and the session stays on "Working".

## Decision
If the file is `idle` in two consecutive reads, both carry a status time (`statusUpdatedAt`, `SessionFileInfo.statusAt`) and it moved forward between them, a working session becomes idle and its open requests end. Both values come from the same file and the same clock, so the objection of 0004 to comparing clocks of different hosts does not apply. The status time is still never compared with event times.

## Alternatives
- Compare the status time with the time of the prompt: two clocks, rejected in 0004.
- Scan more often: narrows the gap without closing it.

## Consequences
- `SessionFileInfo` contains the status time, unlike 0004 says; files without it behave as before.
- An unchanged status time, such as a stale read right after `prompt_submit`, does not end the turn.
- The end of the previous turn, first read after the next prompt, shows `idle` until the next `busy` read or tool call brings "Working" back.
