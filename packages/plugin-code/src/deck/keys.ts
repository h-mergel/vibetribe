export type KeyRole =
  | "slot"
  | "inbox"
  | "limit5h"
  | "limitWeek"
  | "extra"
  | "status"
  | "home"
  | "credits";

export const KEY_ROLES: readonly KeyRole[] = [
  "slot",
  "inbox",
  "limit5h",
  "limitWeek",
  "extra",
  "status",
  "home",
  "credits",
];

/** One visible key: the action instance id plus where it sits. */
export interface KeyPlacement {
  id: string;
  role: KeyRole;
  device: string;
  row: number;
  column: number;
  /** home keys: the SDK's device type, which decides whether a profile exists */
  deviceType?: number;
  /** home keys: the instance setting of the key inside the bundled profile that leads back */
  back?: boolean;
}

/** Top row Inbox, 5h, week, Extra, Status; rows 2–3 are slots 1–10. */
export function defaultMk2Layout(device = "mk2"): KeyPlacement[] {
  const top: KeyRole[] = ["inbox", "limit5h", "limitWeek", "extra", "status"];
  const keys: KeyPlacement[] = top.map((role, column) => ({
    id: `${device}:0:${column}`,
    role,
    device,
    row: 0,
    column,
  }));
  for (let row = 1; row <= 2; row++)
    for (let column = 0; column < 5; column++)
      keys.push({ id: `${device}:${row}:${column}`, role: "slot", device, row, column });
  return keys;
}
