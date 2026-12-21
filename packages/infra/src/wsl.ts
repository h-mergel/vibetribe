import { execFileSync } from "node:child_process";

export type ExecText = (file: string, args: string[], cwd?: string) => string;

const execText: ExecText = (file, args, cwd) =>
  execFileSync(file, args, {
    encoding: "utf8",
    timeout: 5000,
    cwd,
    stdio: ["ignore", "pipe", "ignore"],
  });

/**
 * %USERPROFILE% as a Linux path, e.g. /mnt/c/Users/<you>, for the developer tools that run in WSL;
 * throws outside WSL or without interop. cmd.exe refuses a WSL cwd, so it is asked from /mnt/c.
 */
export function windowsHome(
  deps: { platform: string; env: NodeJS.ProcessEnv; exec: ExecText } = {
    platform: process.platform,
    env: process.env,
    exec: execText,
  },
): string {
  let home: string | null = null;
  if (deps.platform === "linux" && deps.env.WSL_DISTRO_NAME) {
    try {
      const win = deps.exec("cmd.exe", ["/c", "echo %USERPROFILE%"], "/mnt/c").trim();
      if (win !== "" && !win.includes("%")) home = deps.exec("wslpath", ["-u", win]).trim() || null;
    } catch {
      home = null;
    }
  }
  if (home === null) throw new Error("run this in WSL with Windows interop (cmd.exe, wslpath)");
  return home;
}
