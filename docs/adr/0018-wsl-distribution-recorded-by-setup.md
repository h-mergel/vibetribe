# 0018: Setup records the WSL distribution

- Status: accepted (2026-12-16); extends 0011 and 0015

## Context
- The hooks and the opencode plugin recognised WSL only by `WSL_DISTRO_NAME`. WSL sets it for what its own sessions start, not for services, SSH or `sudo`.
- An opencode server that a web client connects to ran without it (seen with 2.4.4). The plugin took the machine for plain Linux and reported nothing, without any message.

## Decision
- Setup in WSL writes the distribution's name to `~/.vibetribe/config.json` (`distro`). Where `WSL_DISTRO_NAME` is missing, hooks and plugin use that name; where it is set, it wins.
- Setup itself still needs the variable. A click on **Set up in WSL** goes through `wsl.exe`, which sets it.

## Alternatives
- **Detecting WSL from the kernel's name:** says that it is WSL, but not which distribution, and the hub needs the name to match sessions. Rejected.
- **Asking users to set the variable:** nobody finds out, because nothing reports the failure. Rejected.

## Consequences
- The reporter bundle changes: all users see "Update hooks" once, and opencode must be restarted after it.
- A home folder copied to another distribution keeps the old name until setup runs there.
