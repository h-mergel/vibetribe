import { isObj } from "@vibetribe/protocol";
import type { GitlabRequest } from "./gitlab/controller";

/** The GitLab request inside `{gitlab: …}`, or null when it is not one exactly. */
export function gitlabRequestOf(value: unknown): GitlabRequest | null {
  if (!isObj(value)) return null;
  switch (value.type) {
    case "refresh":
    case "remove-token":
      return { type: value.type };
    case "token":
      return typeof value.token === "string" ? { type: "token", token: value.token } : null;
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
 * Every `sendToPlugin` goes through here (spec §8): `{setup: …}` to the setup controller (which
 * reads the whole payload), `{gitlab: …}` as a checked request to the GitLab controller, anything
 * else is dropped. Nothing is logged: a payload may carry the token.
 */
export function routeInspectorMessage(
  payload: unknown,
  r: { setup(p: unknown): void; gitlab(p: GitlabRequest): void },
): void {
  if (!isObj(payload)) return;
  if ("setup" in payload) {
    r.setup(payload);
    return;
  }
  if ("gitlab" in payload) {
    const request = gitlabRequestOf(payload.gitlab);
    if (request !== null) r.gitlab(request);
  }
}

/** The only log line a failing inspector message leaves: nothing from the payload. */
export const INSPECTOR_MESSAGE_FAILED = "inspector message failed";

/**
 * The whole `onSendToPlugin` listener, reading the event inside the guard. Nothing may throw back
 * into the SDK: its `tryEmit` catches a synchronous throw from a listener and logs the raw message (token included) at error level as
 * "Failed to parse message" (`@elgato/streamdeck@3.0.2 dist/plugin/connection.js:134-146`).
 */
export function onInspectorMessage(
  ev: { readonly payload: unknown },
  r: { setup(p: unknown): void; gitlab(p: GitlabRequest): void },
  log: (line: string) => void,
): void {
  try {
    routeInspectorMessage(ev.payload, r);
  } catch {
    log(INSPECTOR_MESSAGE_FAILED);
  }
}
