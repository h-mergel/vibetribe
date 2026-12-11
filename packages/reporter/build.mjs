import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const shared = {
  absWorkingDir: fileURLToPath(new URL(".", import.meta.url)),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  logLevel: "warning",
};

const opencode = await build({ ...shared, entryPoints: ["src/opencode/plugin.ts"], write: false });

/** The plugin VibeTribe's setup puts into opencode, as one file with only `node:` imports. */
export const opencodePluginSource = opencode.outputFiles[0].text;

/**
 * One file with only `node:` imports, for Node 20 and later (WSL may run an older Node than
 * Windows). The plugin builds the same in memory and carries it as text.
 */
export const reporterBuild = {
  ...shared,
  entryPoints: ["src/main.ts"],
  define: { __OPENCODE_SOURCE__: JSON.stringify(opencodePluginSource) },
  banner: { js: "#!/usr/bin/env node" },
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await build({ ...reporterBuild, outfile: "dist/reporter.mjs" });
}
