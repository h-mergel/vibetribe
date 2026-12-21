import type { KeyFlash } from "./model";
import { DETAIL } from "./theme";

/** Words on the session tiles (reference renderer): press feedback, details, notes, amounts. */

/** Spec §9 jump feedback: "Open…" while a jump runs; a session without a jump target says so instead. */
export const FLASH_TEXT: Record<KeyFlash, string> = { jumping: "Open…", no_target: "No link" };

/** Short form of a detail (`server_error` → `Server`); tool names stay as they are. */
export function detailLabel(detail: string): string {
  return Object.hasOwn(DETAIL, detail) ? (DETAIL[detail] as string) : detail;
}

const INACTIVE_NOTES: ReadonlySet<string> = new Set([
  "Disabled",
  "No credit",
  "Limit hit",
  "Inactive",
]);

/** True for the extra-tile notes that say extra usage is not active (the amount then shows "off"). */
export function isInactiveNote(note: string | null | undefined): boolean {
  return INACTIVE_NOTES.has(note ?? "");
}

/** The limit-tile note that warns the login runs out soon ("Login 2d 4h"). */
export function isLoginNote(note: string | null | undefined): boolean {
  return note?.startsWith("Login ") ?? false;
}

/** Splits "€12.40" / "12,40 €" into [number, currency sign, sign first]; no sign: [s, ""]. */
export function splitEuro(raw: string): [string, string, boolean] {
  const s = String(raw);
  const m = /^(.*?)\s*([€$£])$/.exec(s) ?? /^([€$£])\s*(.*)$/.exec(s);
  if (!m) return [s, "", false];
  const a = m[1] ?? "";
  const b = m[2] ?? "";
  return /^[€$£]$/.test(a) ? [b, a, true] : [a, b, false];
}
