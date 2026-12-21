import type { CiRole } from "../ids";

export interface CiKeyPlacement {
  id: string;
  role: CiRole;
  /** live key: the instance setting of the key in the bundled profile that leads back */
  back: boolean;
  device: string;
  /** the SDK's device type, which decides whether the bundled profile exists */
  deviceType?: number;
  row: number;
  column: number;
}
