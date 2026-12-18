import type { OsKind } from "@vibetribe/protocol";
import type { Env } from "./env";

export interface HostInfo {
  os: OsKind;
  distro: string | null;
  hostname: string;
}

/**
 * Plain Linux (no WSL) is not supported in v1. WSL sets WSL_DISTRO_NAME only for what its own
 * sessions start; under a service, SSH or sudo it is missing, and `recordedDistro`, the one setup
 * ran in, decides.
 */
export function detectHost(
  platform: string,
  env: Env,
  hostname: string,
  recordedDistro: string | null,
): HostInfo | null {
  if (platform === "win32") return { os: "windows", distro: null, hostname };
  if (platform === "darwin") return { os: "mac", distro: null, hostname };
  const distro = env.WSL_DISTRO_NAME || recordedDistro;
  return platform === "linux" && distro ? { os: "wsl", distro, hostname } : null;
}
