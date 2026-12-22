import { spawn } from "node:child_process";
import {
  closeSync,
  fchmodSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { vibetribeDir } from "../compose-shared";
import type { DetachedSpawnFn } from "./cli";

/** The shell script Terminal runs: no API credentials from the environment, then the login. */
export function signInScript(exe: string): string {
  const quoted = `'${exe.replaceAll("'", "'\\''")}'`;
  return `#!/bin/sh\nunset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN CLAUDE_CODE_OAUTH_TOKEN\nexec ${quoted} auth login\n`;
}

/** Writes atomically (temp file, then rename) with mode 0o700, also over an existing file. */
export function writeExecutableSync(path: string, text: string): void {
  const tmp = `${path}.${process.pid}.tmp`;
  const fd = openSync(tmp, "w", 0o700);
  try {
    writeFileSync(fd, text);
    fchmodSync(fd, 0o700);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
}

export interface SignInMacDeps {
  write?: (path: string, text: string) => void;
  spawn?: DetachedSpawnFn;
}

/**
 * Opens `claude auth login` in a visible Terminal window: writes ~/.vibetribe/sign-in.command and
 * hands it to `/usr/bin/open`. Deliberately no keychain lock check: the user pressed the key and
 * any password prompt then comes from Claude Code itself. True when Terminal was started.
 */
export function startSignInMac(
  exe: string,
  home: string,
  log: (line: string) => void,
  deps: SignInMacDeps = {},
): boolean {
  const file = join(vibetribeDir(home), "sign-in.command");
  try {
    mkdirSync(vibetribeDir(home), { recursive: true });
    (deps.write ?? writeExecutableSync)(file, signInScript(exe));
  } catch (err) {
    log(`sign in failed: ${String(err)}`);
    return false;
  }
  try {
    const child = (deps.spawn ?? ((f, a, o) => spawn(f, a, o)))(
      "/usr/bin/open",
      ["-a", "Terminal", file],
      { detached: true, stdio: "ignore", shell: false },
    );
    child.once("error", (err) => log(`sign in failed: ${String(err)}`));
    child.unref();
    return true;
  } catch (err) {
    log(`sign in failed: ${String(err)}`);
    return false;
  }
}
