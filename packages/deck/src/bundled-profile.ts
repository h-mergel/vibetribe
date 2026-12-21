/**
 * A profile a plugin ships. `entry` is the manifest `Profiles` name that `switchToProfile` takes;
 * `displayName` is the name Stream Deck shows; `seed` keeps each profile's generated ids apart;
 * `layout` holds the keys row by row, and `back` is a key whose instance setting leads back to the
 * previous profile.
 */
export interface BundledProfile<Key extends string> {
  entry: string;
  displayName: string;
  deviceType: number;
  layout: readonly (readonly (Key | "back")[])[];
  seed: string;
}

/** The profile `entry` for a device of `deviceType`, or null when none is made for it. */
export function profileFor<P extends BundledProfile<string>>(
  profiles: readonly P[],
  entry: string,
  deviceType: number | undefined,
): P | null {
  return profiles.find((p) => p.entry === entry && p.deviceType === deviceType) ?? null;
}
