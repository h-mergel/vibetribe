/**
 * Writes the `.streamDeckProfile` VibeTribe CI ships (`pnpm --filter @vibetribe/plugin-ci build`),
 * in the structure of a profile exported by Stream Deck 7: a ZIP with package.json and
 * Profiles/<ID>.sdProfile/{manifest.json,Profiles/<PAGE>/manifest.json,…/Images/}. Only Stream Deck
 * ever reads it, never the plugin. The profile structure itself lives in `@vibetribe/deck/profile`.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type PluginManifest, profileEntries, type ZipEntry, zip } from "@vibetribe/deck/profile";
import { ACTION_UUIDS, PLUGIN_UUID } from "../src/ids";
import { PROFILES } from "../src/layouts";

export { type PluginManifest, type ZipEntry, zip };

const PLUGIN = {
  pluginUuid: PLUGIN_UUID,
  actionUuids: ACTION_UUIDS,
  backRole: "pipelines",
} as const;

/** The zip entries of the profile for the manifest `Profiles` entry `entry`. */
export function bundledProfileEntries(manifest: PluginManifest, entry: string): ZipEntry[] {
  const spec = PROFILES.find((p) => p.entry === entry);
  if (!spec) throw new Error(`${entry} is not a bundled profile`);
  return profileEntries(PLUGIN, manifest, spec);
}

/** Writes `<pluginDir>/<entry>.streamDeckProfile` for each bundled profile; returns the paths. */
export function writeBundledProfiles(pluginDir: string): string[] {
  const manifest = JSON.parse(
    readFileSync(join(pluginDir, "manifest.json"), "utf8"),
  ) as PluginManifest & { Profiles: { Name: string }[] };
  return PROFILES.map(({ entry }) => {
    if (!manifest.Profiles.some((p) => p.Name === entry))
      throw new Error(`manifest.json has no Profiles entry ${entry}`);
    const path = join(pluginDir, `${entry}.streamDeckProfile`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, zip(bundledProfileEntries(manifest, entry)));
    return path;
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dir = fileURLToPath(new URL(`../${PLUGIN_UUID}.sdPlugin`, import.meta.url));
  for (const path of writeBundledProfiles(dir)) process.stdout.write(`${path}\n`);
}
