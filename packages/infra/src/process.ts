import { execFile } from "node:child_process";

const EXEC_TIMEOUT_MS = 5_000;

/** Whether the login keychain is unlocked; rejects on error or timeout. */
export type IsUnlocked = () => Promise<boolean>;
/** Runs `file`; `stdin`, when given, is written and then closed (a secret goes there, never in argv). */
export type QuietExec = (file: string, args: string[], stdin?: string) => Promise<string>;

/** `child_process.execFile` as `execQuiet` uses it. */
export type ExecQuietFile = (
  file: string,
  args: string[],
  options: { encoding: "utf8"; timeout: number; shell: false; windowsHide: true },
  callback: (err: Error | null, stdout: string, stderr: string) => void,
) => {
  stdin: { end(data?: string): void; on(event: "error", listener: () => void): unknown } | null;
};

/**
 * Runs a macOS tool without a shell, 5 s timeout, stdin closed at once (after writing `stdin`, if
 * given) so it can never wait for input. A rejection carries only the exit code or `"timeout"`, never the output.
 */
export const execQuiet =
  (run: ExecQuietFile = execFile): QuietExec =>
  (file, args, stdin) =>
    new Promise((resolve, reject) => {
      const options = {
        encoding: "utf8",
        timeout: EXEC_TIMEOUT_MS,
        shell: false,
        windowsHide: true,
      } as const;
      const child = run(file, args, options, (err, stdout) =>
        err ? reject(new Error(failureCode(err))) : resolve(stdout),
      );
      // a tool that exits before stdin closes makes it emit EPIPE; the exit code decides
      child.stdin?.on("error", () => {});
      child.stdin?.end(stdin);
    });

export function failureCode(err: unknown): string {
  const e = err as { code?: unknown; killed?: unknown } | null;
  if (e?.killed === true || e?.code === "ETIMEDOUT") return "timeout";
  return typeof e?.code === "number" || typeof e?.code === "string" ? String(e.code) : "error";
}

/** JXA: the default keychain's status, bit 1 set = unlocked. Never shows a dialog. */
export const KEYCHAIN_STATUS_SCRIPT = [
  "ObjC.import('Security');",
  "ObjC.bindFunction('SecKeychainCopyDefault', ['int', ['void **']]);",
  "ObjC.bindFunction('SecKeychainGetStatus', ['int', ['void *', 'unsigned int *']]);",
  "const kc = Ref(); const st = Ref();",
  "$.SecKeychainCopyDefault(kc) === 0 && $.SecKeychainGetStatus(kc[0], st) === 0 && (st[0] & 1) === 1 ? 'unlocked' : 'locked';",
].join("\n");

export function keychainStatus(exec: QuietExec = execQuiet()): IsUnlocked {
  return async () =>
    (
      await exec("/usr/bin/osascript", ["-l", "JavaScript", "-e", KEYCHAIN_STATUS_SCRIPT])
    ).trim() === "unlocked";
}

export function isProcessAlive(
  pid: number,
  kill: (pid: number, signal: number) => unknown = process.kill.bind(process),
): boolean {
  try {
    kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: the process exists but belongs to someone else
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

export const PARENT_CHECK_MS = 5_000;

/**
 * Stream Deck starts the plugin and does not always stop it: when the parent is gone the plugin
 * would linger as an orphan holding the hub port. Calls `onGone` once, then stops watching.
 * Returns a function that stops the watch.
 */
export function watchParent(
  ppid: number,
  isAlive: (pid: number) => boolean,
  onGone: () => void,
): () => void {
  const handle = setInterval(() => {
    if (isAlive(ppid)) return;
    clearInterval(handle);
    onGone();
  }, PARENT_CHECK_MS);
  handle.unref();
  return () => clearInterval(handle);
}
