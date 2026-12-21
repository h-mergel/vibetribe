import { join } from "node:path";
import { execQuiet, keychainStatus, type Platform } from "@vibetribe/infra";
import { KeychainTokenStore } from "./gitlab/keychain-store";
import { GitlabTokenStore, nodeTokenFs, powershellRunner } from "./gitlab/token-store";
import type { GitlabTokens } from "./gitlab/tokens";

/** The GitLab token at rest on `platform`; building the store runs nothing until it is used. */
export function gitlabTokensFor(
  platform: Platform,
  home: string,
  log: (line: string) => void,
): GitlabTokens {
  if (platform === "mac")
    return new KeychainTokenStore({ isUnlocked: keychainStatus(), exec: execQuiet(), log });
  return new GitlabTokenStore({
    path: join(home, ".vibetribe", "gitlab-token"),
    run: powershellRunner(),
    fs: nodeTokenFs(),
    log,
  });
}
