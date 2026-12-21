import { isObj } from "@vibetribe/protocol";

/**
 * Every `sendToPlugin` goes through here (spec §8): `{setup: …}` to the setup controller (which
 * reads the whole payload); anything else, messages of an older page included, is dropped.
 * Nothing is logged: a payload may carry a secret.
 */
export function routeInspectorMessage(payload: unknown, setup: (p: unknown) => void): void {
  if (isObj(payload) && "setup" in payload) setup(payload);
}

/** The only log line a failing inspector message leaves: nothing from the payload. */
export const INSPECTOR_MESSAGE_FAILED = "inspector message failed";

/**
 * The whole `onSendToPlugin` listener, reading the event inside the guard. Nothing may throw back
 * into the SDK: its `tryEmit` catches a synchronous throw from a listener and logs the raw message (token included) at error level as
 * "Failed to parse message" (`@elgato/streamdeck@3.0.8 dist/connection.js:136-150`).
 */
export function onInspectorMessage(
  ev: { readonly payload: unknown },
  setup: (p: unknown) => void,
  log: (line: string) => void,
): void {
  try {
    routeInspectorMessage(ev.payload, setup);
  } catch {
    log(INSPECTOR_MESSAGE_FAILED);
  }
}
