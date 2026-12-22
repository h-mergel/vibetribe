import { isObj } from "@vibetribe/infra";
import type { GitlabRequest } from "./gitlab/panel";

/** The only log line a failing inspector message leaves: nothing from the payload. */
export const INSPECTOR_MESSAGE_FAILED = "inspector message failed";

function requestOf(value: unknown): GitlabRequest | null {
  if (!isObj(value)) return null;
  switch (value.type) {
    case "refresh":
    case "remove-token":
      return { type: value.type };
    case "token":
      return typeof value.token === "string"
        ? {
            type: "token",
            token: value.token,
            origin: typeof value.origin === "string" ? value.origin : null,
          }
        : null;
    case "add-project":
      return typeof value.path === "string" ? { type: "add-project", path: value.path } : null;
    case "remove-project":
      return Number.isSafeInteger(value.id)
        ? { type: "remove-project", id: value.id as number }
        : null;
    default:
      return null;
  }
}

/**
 * Every `sendToPlugin` goes through here: `{gitlab: …}` becomes a checked request, anything else is
 * dropped. Nothing may throw back into the SDK, whose listener guard would log the raw message
 * (token included); a failure leaves `INSPECTOR_MESSAGE_FAILED` only.
 */
export function routeInspector(
  msg: unknown,
  h: { gitlab(r: GitlabRequest): void; refresh(): void },
  log: (line: string) => void,
): void {
  try {
    if (!isObj(msg)) return;
    const request = requestOf(msg.gitlab);
    if (request === null) return;
    if (request.type === "refresh") h.refresh();
    else h.gitlab(request);
  } catch {
    log(INSPECTOR_MESSAGE_FAILED);
  }
}
