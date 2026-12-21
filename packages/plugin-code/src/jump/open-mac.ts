import { spawn } from "node:child_process";
import type { JumpOpener } from "./opener";
import { isJumpUrl } from "./target";

export const CLAUDE_DESKTOP_BUNDLE_ID = "com.anthropic.claudefordesktop";

const OPEN_PATH = "/usr/bin/open";
const OPEN_TIMEOUT_MS = 10_000;

/** The part of a child process the opener uses; node's ChildProcess satisfies it. */
export interface MacOpenChild {
  once(event: "exit", listener: (code: number | null) => void): unknown;
  on(event: "error", listener: (err: Error) => void): unknown;
  kill(): unknown;
}

export type MacSpawn = (
  file: string,
  args: string[],
  options: { stdio: "ignore"; shell: false },
) => MacOpenChild;

const defaultSpawn: MacSpawn = (file, args, options) => spawn(file, args, options);

/**
 * Mac adapter: `/usr/bin/open -b <Claude Desktop> <url>` from its absolute path, without a shell.
 * Only links that pass `isJumpUrl` start a process. The result is known once `open` exits, so the
 * press feedback waits for it; a hung `open` is killed after 10 s.
 */
export function createMacOpener(
  log: (line: string) => void,
  spawnFn: MacSpawn = defaultSpawn,
): JumpOpener {
  return {
    open(url) {
      if (!isJumpUrl(url)) {
        log(`jump refused: ${JSON.stringify(url.slice(0, 80))} is not a claude link`);
        return Promise.resolve("failed");
      }
      return new Promise((resolve) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let settled = false;
        const done = (result: "opened" | "failed", line?: string): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (line) log(line);
          resolve(result);
        };
        try {
          // only opencode registers its scheme, so the link alone finds the app
          const args = url.startsWith("opencode:") ? [url] : ["-b", CLAUDE_DESKTOP_BUNDLE_ID, url];
          const child = spawnFn(OPEN_PATH, args, {
            stdio: "ignore",
            shell: false,
          });
          // the error listener stays: an unhandled 'error' event would end the plugin
          child.on("error", (err) => done("failed", `jump failed: ${String(err)}`));
          child.once("exit", (code) =>
            code === 0 ? done("opened") : done("failed", `jump failed: exit ${code}`),
          );
          timer = setTimeout(() => {
            child.kill();
            done("failed", `jump failed: open did not exit within ${OPEN_TIMEOUT_MS / 1000} s`);
          }, OPEN_TIMEOUT_MS);
        } catch (err) {
          done("failed", `jump failed: ${String(err)}`);
        }
      });
    },
  };
}
