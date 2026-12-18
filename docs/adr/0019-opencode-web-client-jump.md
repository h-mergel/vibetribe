# 0019: opencode sessions in WSL open in opencode's web client

- Status: accepted (2026-12-18); extends 0015

## Context
- opencode Desktop opens `opencode://session/<id>` only on its own machine; it does not reach a server inside WSL. Sessions in WSL had no jump.
- People run opencode in WSL as a service (`opencode serve`) and use its web client in the browser. The server serves that client itself.
- The web client shows a session at `<server>/server/<base64url of the server address>/session/<id>` (seen with opencode 2.4.4). Newer versions redirect that path to `/?session=<id>` (opencode source, December 2026).
- opencode's plugin context does not tell a plugin the server's own address.

## Decision
- A global setting `opencodeWeb` holds the web client's address (`http` or `https`, origin only). Empty means no jump, as before.
- For an opencode session in WSL with that setting, the jump link is the path form above. Sessions on Windows and the Mac keep `opencode://`.
- The page opens through Stream Deck's `openUrl`, never through the OS opener. A separate check allows exactly the configured origin and exactly the path form, as for GitLab pages.

## Alternatives
- **`/?session=<id>`:** shorter, but not seen working on 2.4.4. Rejected for now.
- **Learning the address from the plugin:** opencode does not offer it; guessing ports is fragile. Rejected.
- **Using the web client for Windows sessions too:** opencode Desktop already works there. Not done (YAGNI).

## Consequences
- Every press on a session key opens a new browser tab. The inbox key does not open web links, so cycling through it opens none.
- The setting has no copy outside Stream Deck (unlike GitLab's). If Stream Deck loses its global settings, the address has to be entered again.
- The address is an undocumented route of opencode's web client; if it changes, the press opens the client's start page or an error, and the key still says "Open…".
- A server with a password shows the web client's own sign-in.
