/** The error for a reply that is no JSON. */
export const INVALID_RESPONSE = "invalid response";
/** The error for JSON that no longer has the shape its endpoint had. */
export const UNEXPECTED_RESPONSE = "unexpected response";

/**
 * Only fixed strings leave this module as error messages: thrown errors may carry the token.
 * This is the one place to audit for that.
 */
export function networkErrorMessage(err: unknown): "timeout" | "network error" {
  const name = typeof err === "object" && err !== null && "name" in err ? err.name : undefined;
  return name === "TimeoutError" || name === "AbortError" ? "timeout" : "network error";
}

/** What a log line may say about a caught error: its name, never its message, which could quote a URL or token. */
export const errorName = (err: unknown): string => (err instanceof Error ? err.name : typeof err);
