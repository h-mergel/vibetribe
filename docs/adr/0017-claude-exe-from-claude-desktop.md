# 0017: `claude.exe` also from Claude Desktop

- Status: accepted (2026-12-16); extends 0003

## Context
- Sign-in and token refresh need a `claude.exe`. The plugin looked for it only on the `PATH`, once at its start.
- Claude Desktop is enough to use Claude Code, but puts nothing on the `PATH`. Users with only Desktop got the README instead of a sign-in window.
- Desktop keeps a complete CLI in `%LOCALAPPDATA%\Claude-Data\<package>\claude-code\<version>\<build>\claude.exe` (seen with 2.1.345 and 2.1.347). Its `claude auth login` writes the credentials file VibeTribe reads (tried on a PC without another CLI). Desktop's own login stays separate.

## Decision
- **Order:** the `PATH`, then `%USERPROFILE%\.local\bin` (native installer), then Desktop's newest version.
- **Look again** before each sign-in and each refresh: Desktop's path changes with its updates, and the plugin keeps the `PATH` it was started with.
- VibeTribe only runs that file; it never copies or changes it.

## Alternatives
- **Asking users to install the CLI:** a second installation of something they already have. Rejected.
- **Reading Desktop's own login:** internal to the app and undocumented. Rejected.

## Consequences
- Users with only Claude Desktop still sign in once, in the browser.
- The folder is undocumented. If it moves, they get the README again, as before.
- A copy that Desktop's update removes between lookup and start fails that one attempt.
- The Mac lookup is unchanged.
