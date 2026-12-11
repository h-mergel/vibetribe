import { spawn } from "node:child_process";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import type { GitlabTokens } from "./tokens";

/**
 * Runs a Windows PowerShell script with `stdin` as its input. `code` is null when the process
 * could not start, failed, or was killed after the timeout. stderr is never part of the result.
 */
export type RunPowerShell = (
  script: string,
  stdin: string,
) => Promise<{ code: number | null; stdout: string }>;

export const POWERSHELL_EXE = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";

const TIMEOUT_MS = 10_000;

/** The part of a child process the runner uses; node's ChildProcess satisfies it. */
export interface PowershellChild {
  stdin: NodeJS.WritableStream | null;
  stdout: NodeJS.ReadableStream | null;
  kill(): boolean;
  on(event: "close", listener: (code: number | null) => void): unknown;
  on(event: "error", listener: (err: Error) => void): unknown;
}

export type PowershellSpawn = (
  file: string,
  args: readonly string[],
  options: { shell: false; windowsHide: true; stdio: ["pipe", "pipe", "ignore"] },
) => PowershellChild;

const nodeSpawn: PowershellSpawn = (file, args, options) => spawn(file, [...args], options);

/**
 * The real runner (spec §8): Windows PowerShell by absolute path, no shell, the script as the only
 * argument and the payload over stdin, so neither the token nor the blob is ever on a command line
 * or in the environment. stdout is read as UTF-8 and trimmed; stderr is discarded unread.
 */
export function powershellRunner(
  o: { spawn?: PowershellSpawn; timeoutMs?: number } = {},
): RunPowerShell {
  const spawnFn = o.spawn ?? nodeSpawn;
  const timeoutMs = o.timeoutMs ?? TIMEOUT_MS;
  return (script, stdin) =>
    new Promise((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (code: number | null, stdout: string) => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        resolve({ code, stdout: code === null ? "" : stdout.trim() });
      };
      let child: PowershellChild;
      try {
        child = spawnFn(POWERSHELL_EXE, ["-NoProfile", "-NonInteractive", "-Command", script], {
          shell: false,
          windowsHide: true,
          stdio: ["pipe", "pipe", "ignore"],
        });
      } catch {
        finish(null, "");
        return;
      }
      const chunks: Buffer[] = [];
      child.stdout?.on("data", (d: Buffer | string) => {
        chunks.push(typeof d === "string" ? Buffer.from(d, "utf8") : d);
      });
      // an unhandled 'error' event would end the plugin; its text is not kept
      child.on("error", () => finish(null, ""));
      child.on("close", (code) => finish(code, Buffer.concat(chunks).toString("utf8")));
      timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // nothing more to do; the result is already a failure
        }
        finish(null, "");
      }, timeoutMs);
      // a process that dies early makes the write fail with EPIPE; 'close' reports that
      child.stdin?.on("error", () => {});
      child.stdin?.end(stdin, "utf8");
    });
}

// The exact scripts (spec §8). The payload goes over stdin, never as an argument.
const PROTECT =
  "Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd(); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($t),$null,'CurrentUser'))";
const UNPROTECT =
  "Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd(); [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($t.Trim()),$null,'CurrentUser'))";

export interface TokenFs {
  read(p: string): Promise<string | null>;
  write(p: string, t: string): Promise<void>;
  remove(p: string): Promise<void>;
}

const isMissing = (err: unknown): boolean => (err as NodeJS.ErrnoException)?.code === "ENOENT";

/**
 * The real file port: a missing file reads as null and removes as done; a write goes through
 * `<path>.tmp` (written, fsynced, renamed over), so a crash never leaves half a blob behind.
 */
export function nodeTokenFs(): TokenFs {
  return {
    read: async (p) => {
      try {
        return await readFile(p, "utf8");
      } catch (err) {
        if (isMissing(err)) return null;
        throw err;
      }
    },
    write: async (p, t) => {
      await mkdir(dirname(p), { recursive: true });
      const tmp = `${p}.tmp`;
      try {
        const file = await open(tmp, "w", 0o600);
        try {
          await file.writeFile(t, "utf8");
          await file.sync();
        } finally {
          await file.close();
        }
        await rename(tmp, p);
      } catch (err) {
        await rm(tmp, { force: true }).catch(() => {});
        throw err;
      }
    },
    remove: async (p) => {
      try {
        await rm(p);
      } catch (err) {
        if (!isMissing(err)) throw err;
      }
    },
  };
}

/** `https://host[:port]` without a trailing slash, or null for anything that is not an https URL. */
function httpsOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * JSON with every non-ASCII character escaped: Windows PowerShell reads stdin and writes stdout in
 * the console code page, so only ASCII crosses the pipe unchanged.
 */
function asciiJson(value: unknown): string {
  return JSON.stringify(value).replace(
    /[\u007f-\uffff]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/**
 * The GitLab token at rest (spec §8): DPAPI `CurrentUser`, bound to the origin it was entered for.
 * The file holds only the base64 DPAPI output of `{v:1, origin, token}`; there is no plaintext
 * fallback. Log lines are fixed words: never the token, the blob or the origin.
 */
export class GitlabTokenStore implements GitlabTokens {
  private readonly path: string;
  private readonly run: RunPowerShell;
  private readonly fs: TokenFs;
  private readonly log: (l: string) => void;

  constructor(o: { path: string; run: RunPowerShell; fs: TokenFs; log: (l: string) => void }) {
    this.path = o.path;
    this.run = o.run;
    this.fs = o.fs;
    this.log = o.log;
  }

  /** Protects and writes the token; on any failure nothing is written. */
  async save(origin: string, token: string): Promise<"saved" | "not_saved"> {
    const o = httpsOrigin(origin);
    if (o === null || token === "") {
      this.log("gitlab token: not saved");
      return "not_saved";
    }
    try {
      const r = await this.run(PROTECT, asciiJson({ v: 1, origin: o, token }));
      if (r.code !== 0 || r.stdout === "" || !/^[A-Za-z0-9+/]+=*$/.test(r.stdout)) {
        this.log("gitlab token: not saved");
        return "not_saved";
      }
      await this.fs.write(this.path, r.stdout);
    } catch {
      this.log("gitlab token: not saved");
      return "not_saved";
    }
    this.log("gitlab token: saved");
    return "saved";
  }

  /**
   * The token stored for `origin`, or null. A file that cannot be decrypted is kept (DPAPI may be
   * failing only for now); a decrypted blob that is malformed or bound to another origin is removed.
   */
  async load(origin: string): Promise<string | null> {
    const want = httpsOrigin(origin);
    if (want === null) return null;
    let blob: string | null;
    try {
      blob = await this.fs.read(this.path);
    } catch {
      this.log("gitlab token: unreadable");
      return null;
    }
    if (blob === null) return null;
    let plain: string;
    try {
      const r = await this.run(UNPROTECT, blob);
      if (r.code !== 0 || r.stdout === "") {
        this.log("gitlab token: unreadable");
        return null;
      }
      plain = r.stdout;
    } catch {
      this.log("gitlab token: unreadable");
      return null;
    }
    const parsed = parse(plain);
    if (parsed === null) {
      this.log("gitlab token: invalid, discarded");
      await this.discard();
      return null;
    }
    if (parsed.origin !== want) {
      this.log("gitlab token: other origin, discarded");
      await this.discard();
      return null;
    }
    return parsed.token;
  }

  async clear(): Promise<void> {
    await this.fs.remove(this.path);
  }

  private async discard(): Promise<void> {
    try {
      await this.fs.remove(this.path);
    } catch {
      this.log("gitlab token: not removed");
    }
  }
}

function parse(plain: string): { origin: string; token: string } | null {
  let v: unknown;
  try {
    v = JSON.parse(plain);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null) return null;
  const b = v as Record<string, unknown>;
  if (b.v !== 1 || typeof b.origin !== "string" || typeof b.token !== "string" || b.token === "")
    return null;
  const origin = httpsOrigin(b.origin);
  return origin === null ? null : { origin, token: b.token };
}
