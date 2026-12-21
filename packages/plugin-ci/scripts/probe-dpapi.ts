/**
 * Manual probe, run once by hand on Windows (never by vitest): round-trips the dummy string
 * `vibetribe-probe` through the real DPAPI runner and a file in a fresh temp folder, then deletes
 * the folder. Prints only `ok` or `failed`. Never use a real token here.
 *
 * Bundle with esbuild outside the repo and run it with Stream Deck's node, for example:
 *   esbuild packages/plugin-ci/scripts/probe-dpapi.ts --bundle --platform=node --format=esm --outfile=<temp>/probe-dpapi.mjs
 *   & "$env:USERPROFILE\.vibetribe\node-24.22.1.exe" <temp>\probe-dpapi.mjs
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GitlabTokenStore, powershellRunner } from "../src/gitlab/token-store";

const DUMMY = "vibetribe-probe";
const ORIGIN = "https://gitlab.com";

async function probe(): Promise<boolean> {
  const dir = await mkdtemp(join(tmpdir(), "vt-dpapi-probe-"));
  const path = join(dir, "gitlab-token");
  try {
    const store = new GitlabTokenStore({
      path,
      run: powershellRunner(),
      fs: {
        read: async (p) => {
          try {
            return await readFile(p, "utf8");
          } catch {
            return null;
          }
        },
        write: (p, t) => writeFile(p, t, "utf8"),
        remove: (p) => rm(p, { force: true }),
      },
      log: () => {},
    });
    if ((await store.save(ORIGIN, DUMMY)) !== "saved") return false;
    const onDisk = await readFile(path, "utf8");
    if (onDisk.includes(DUMMY)) return false;
    const back = await store.load(ORIGIN);
    await store.clear();
    return back === DUMMY;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (process.platform === "darwin") {
  console.log("skipped: DPAPI exists only on Windows; the Mac keeps the token in the keychain");
  process.exitCode = 2;
} else
  probe().then(
    (ok) => {
      console.log(ok ? "ok" : "failed");
      process.exitCode = ok ? 0 : 1;
    },
    () => {
      console.log("failed");
      process.exitCode = 1;
    },
  );
