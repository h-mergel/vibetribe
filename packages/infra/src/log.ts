import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const LOG_MAX_BYTES = 1_000_000;
const LOG_KEEP = 5;

/** %APPDATA%, or its default under the profile. */
export const roamingDirOf = (env: NodeJS.ProcessEnv, home: string): string =>
  env.APPDATA ?? join(home, "AppData", "Roaming");

/** %APPDATA%\vibetribe — the only place the hub and the plugin write to (spec §11.1). */
export function dataDirOf(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return join(roamingDirOf(env, home), "vibetribe");
}

/**
 * Plain rotating log: <name>.log, <name>.1.log … <name>.4.log, 1 MB each. Never logs tokens.
 * Every failure is swallowed: logging must never stop the hub or the plugin.
 */
export function createFileLog(dir: string, name: string): (line: string) => void {
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    // without a log directory the caller still runs; append() fails silently below
  }
  const file = join(dir, `${name}.log`);
  return (line: string): void => {
    try {
      if (existsSync(file) && statSync(file).size > LOG_MAX_BYTES) {
        for (let i = LOG_KEEP - 1; i >= 1; i--) {
          const from = i === 1 ? file : join(dir, `${name}.${i - 1}.log`);
          if (existsSync(from)) renameSync(from, join(dir, `${name}.${i}.log`));
        }
      }
    } catch {
      // a failing rotation must not stop appending
    }
    try {
      appendFileSync(file, `${new Date().toISOString()} ${line}\n`);
    } catch {
      // nothing left to report to
    }
  };
}
