/**
 * Writes the `.streamDeckProfile` the plugin ships (`pnpm plugin:build`), in the structure of a
 * profile exported by Stream Deck 7: a ZIP with package.json and
 * Profiles/<ID>.sdProfile/{manifest.json,Profiles/<PAGE>/manifest.json,…/Images/}. The file is
 * generated from the declarations below and only ever read by Stream Deck, never by the plugin.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type PluginManifest, profileEntries, type ZipEntry, zip } from "@vibetribe/deck/profile";
import { ACTION_UUIDS, BUNDLED_PROFILE, PLUGIN_UUID } from "../src/ids";
import { PROFILES } from "../src/layouts";

export { type PluginManifest, type ZipEntry, zip };

const PLUGIN = { pluginUuid: PLUGIN_UUID, actionUuids: ACTION_UUIDS, backRole: "home" } as const;

/** The zip entries of the profile for the manifest `Profiles` entry `entry`. */
export function bundledProfileEntries(
  manifest: PluginManifest,
  entry: string = BUNDLED_PROFILE,
): ZipEntry[] {
  const spec = PROFILES.find((p) => p.entry === entry);
  if (!spec) throw new Error(`${entry} is not a bundled profile`);
  return profileEntries(PLUGIN, manifest, spec);
}

/** Writes `<pluginDir>/<manifest entry name>.streamDeckProfile` for each bundled profile; returns the paths. */
export function writeBundledProfile(pluginDir: string, manifest: PluginManifest): string[] {
  return PROFILES.map(({ entry }) => {
    const path = join(pluginDir, `${entry}.streamDeckProfile`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, zip(bundledProfileEntries(manifest, entry)));
    return path;
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dir = fileURLToPath(new URL(`../${PLUGIN_UUID}.sdPlugin`, import.meta.url));
  const manifest = JSON.parse(
    readFileSync(join(dir, "manifest.json"), "utf8"),
  ) as PluginManifest & {
    Profiles: { Name: string }[];
  };
  for (const { entry } of PROFILES)
    if (!manifest.Profiles.some((p) => p.Name === entry))
      throw new Error(`manifest.json has no Profiles entry ${entry}`);
  for (const path of writeBundledProfile(dir, manifest)) process.stdout.write(`${path}\n`);
}
