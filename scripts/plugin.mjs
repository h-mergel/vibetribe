/**
 * `pnpm <script> [code|ci] [args…]`: runs a root script for one plugin, Code when the first
 * argument names neither; the remaining arguments go to the tool. Runs from the repo root.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PLUGINS = {
  code: { dir: "packages/plugin-code", uuid: "dev.h2k.vibetribe" },
  ci: { dir: "packages/plugin-ci", uuid: "dev.h2k.vibetribe-ci" },
};

const BUILD = {
  code: [
    ["pnpm", "--filter", "@vibetribe/plugin-code", "build"],
    ["tsx", "packages/plugin-code/scripts/bundled-profile.ts"],
  ],
  ci: [["pnpm", "--filter", "@vibetribe/plugin-ci", "build"]],
};

const CODE_ONLY = {
  "plugin:headless": "packages/plugin-code/src/headless.ts",
  "deck:render": "packages/plugin-code/scripts/render-scenario.ts",
  "profile:layout": "packages/plugin-code/scripts/profile-files.ts",
};

const DRIFT = {
  code: "packages/plugin-code/scripts/drift.ts",
  ci: "packages/plugin-ci/scripts/drift.ts",
};

/** The commands `command` runs for `argv`, each `[file, ...args]`, or why it cannot. */
export function planOf(command, argv) {
  const named = argv[0] === "code" || argv[0] === "ci";
  const which = named ? argv[0] : "code";
  const rest = named ? argv.slice(1) : argv;
  const { dir, uuid } = PLUGINS[which];
  const build = BUILD[which];
  const noArgs = (steps) =>
    rest.length === 0 ? { steps } : { error: `${command}: unexpected argument ${rest[0]}` };
  switch (command) {
    case "plugin:build":
      return noArgs(build);
    case "plugin:pack":
      return noArgs([
        ...build,
        ["bash", "scripts/pack.sh", dir, uuid],
        ["tsx", `${dir}/scripts/marketplace-media.ts`, `dist/${uuid}/marketplace`],
      ]);
    case "plugin:deploy":
      return noArgs([...build, ["bash", "scripts/deploy.sh", dir, uuid]]);
    case "drift":
      return { steps: [["tsx", DRIFT[which], ...rest]] };
    case "plugin:headless":
    case "deck:render":
    case "profile:layout":
      return which === "ci"
        ? { error: `${command}: not available for ci` }
        : { steps: [["tsx", CODE_ONLY[command], ...rest]] };
    default:
      return { error: `unknown command ${command}` };
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [command = "", ...argv] = process.argv.slice(2);
  const plan = planOf(command, argv);
  if ("error" in plan) {
    process.stderr.write(`${plan.error}\n`);
    process.exit(1);
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  for (const [file, ...args] of plan.steps) {
    const res = spawnSync(file, args, { cwd: root, stdio: "inherit" });
    if (res.error) {
      process.stderr.write(`${file}: ${res.error.message}\n`);
      process.exit(1);
    }
    if (res.status !== 0) process.exit(res.status ?? 1);
  }
}
