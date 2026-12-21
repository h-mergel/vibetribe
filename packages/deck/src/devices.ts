/** Facts about one Stream Deck model; which key does what is the plugin's business. */
export interface DeviceInfo {
  /** `device.type` the Stream Deck SDK reports */
  type: number;
  /** `Device.Model` in a profile manifest */
  model: string;
  columns: number;
  rows: number;
}

export const DEVICES: readonly DeviceInfo[] = [
  { type: 0, model: "20GBL9901", columns: 5, rows: 3 },
];

export function deviceOfType(type: number | undefined): DeviceInfo | null {
  return type === undefined ? null : (DEVICES.find((d) => d.type === type) ?? null);
}

export function deviceOfModel(model: string): DeviceInfo | null {
  return DEVICES.find((d) => d.model === model) ?? null;
}
