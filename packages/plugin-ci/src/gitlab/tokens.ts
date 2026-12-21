/** The GitLab token at rest, bound to the origin it was entered for. Never logs the token. */
export interface GitlabTokens {
  save(origin: string, token: string): Promise<"saved" | "not_saved">;
  /** The token stored for `origin`, or null; rejects when it cannot be read for now. */
  load(origin: string): Promise<string | null>;
  /** Rejects when the token could not be removed. */
  clear(): Promise<void>;
}
