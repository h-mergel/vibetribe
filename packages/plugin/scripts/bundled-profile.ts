/**
 * Writes the `.streamDeckProfile` the plugin ships (`pnpm plugin:build`), in the structure of a
 * profile exported by Stream Deck 7: a ZIP with package.json and
 * Profiles/<ID>.sdProfile/{manifest.json,Profiles/<PAGE>/manifest.json,…/Images/}. The file is
 * generated from the declarations below and only ever read by Stream Deck, never by the plugin.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { crc32, deflateRawSync } from "node:zlib";
import type { KeyRole } from "../src/deck/keys";
import { ACTION_UUIDS, BUNDLED_PROFILE, PIPELINES_PROFILE, PLUGIN_UUID } from "../src/ids";
import { checkPage, checkProfile, MK2_MODEL } from "./profile-layout";

/** The MK.2 keys by row; `back` is a home key with the instance setting that leads back. */
type Layout = readonly (readonly (KeyRole | "back")[])[];
const LAYOUT: Layout = [
  ["back", "inbox", "limit5h", "limitWeek", "extra"],
  ["status", "slot", "slot", "slot", "slot"],
  ["slot", "slot", "slot", "slot", "slot"],
];
/** The pipelines profile (spec §4.3): back and status as above, 13 pipeline keys. */
export const PIPELINES_LAYOUT: Layout = [
  ["back", "pipeline", "pipeline", "pipeline", "pipeline"],
  ["status", "pipeline", "pipeline", "pipeline", "pipeline"],
  ["pipeline", "pipeline", "pipeline", "pipeline", "pipeline"],
];

/** The manifest `Profiles` entries the build writes; `seed` keeps each profile's ids apart. */
export const BUNDLED_PROFILES: readonly { entry: string; layout: Layout; seed: string }[] = [
  { entry: BUNDLED_PROFILE, layout: LAYOUT, seed: "" },
  { entry: PIPELINES_PROFILE, layout: PIPELINES_LAYOUT, seed: "pipelines-" },
];
const NO_PAGE = "00000000-0000-0000-0000-000000000000";
/** The oldest app the manifest allows (`Software.MinimumVersion`). */
const APP_VERSION = "7.1.0.0";
const OS_VERSION = "10.0.19045";

export interface PluginManifest {
  Version: string;
  Name: string;
  Actions: { UUID: string; Name: string }[];
}

/** A file, or a folder when `data` is absent. */
export interface ZipEntry {
  name: string;
  data?: Buffer;
}

/** Stable ids: the same declarations always give the same file. */
function idOf(seed: string, prefix = ""): string {
  const h = createHash("sha1").update(`vibetribe-profile-${prefix}${seed}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const page = (actions: Record<string, unknown> | null) => ({
  Controllers: [{ Actions: actions, Type: "Keypad" }],
  Icon: "",
  Name: "",
});

function actions(
  manifest: PluginManifest,
  layout: Layout,
  prefix: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [row, keys] of layout.entries())
    for (const [column, key] of keys.entries()) {
      const place = `${column},${row}`;
      const back = key === "back";
      const uuid = ACTION_UUIDS[key === "back" ? "home" : key];
      const name = manifest.Actions.find((a) => a.UUID === uuid)?.Name;
      if (!name) throw new Error(`${uuid} is not in the manifest`);
      out[place] = {
        ActionID: idOf(`key-${place}`, prefix),
        LinkedTitle: true,
        Name: name,
        Plugin: { Name: manifest.Name, UUID: PLUGIN_UUID, Version: manifest.Version },
        Resources: null,
        Settings: back ? { back: true } : {},
        State: 0,
        States: [{}],
        UUID: uuid,
      };
    }
  return out;
}

const json = (value: unknown): Buffer => Buffer.from(JSON.stringify(value), "utf8");

/** The zip entries of the profile for the manifest `Profiles` entry `entry`. */
export function bundledProfileEntries(
  manifest: PluginManifest,
  entry: string = BUNDLED_PROFILE,
): ZipEntry[] {
  const spec = BUNDLED_PROFILES.find((p) => p.entry === entry);
  if (!spec) throw new Error(`${entry} is not a bundled profile`);
  const { seed, layout } = spec;
  // The first profile keeps the plugin's name; the others append what follows "VibeTribe" in the entry.
  const suffix = entry.slice(BUNDLED_PROFILE.length);
  const name = `${manifest.Name}${suffix}`;
  const root = `Profiles/${idOf("profile", seed).toUpperCase()}.sdProfile`;
  const defaultPage = idOf("default-page", seed);
  const contentPage = idOf("content-page", seed);
  const pageEntries = (id: string, actionsOfPage: Record<string, unknown> | null): ZipEntry[] => {
    const dir = `${root}/Profiles/${id.toUpperCase()}`;
    return [
      { name: `${dir}/` },
      { name: `${dir}/Images/` },
      { name: `${dir}/manifest.json`, data: json(page(actionsOfPage)) },
    ];
  };
  return [
    {
      name: "package.json",
      data: json({
        AppVersion: APP_VERSION,
        DeviceModel: MK2_MODEL,
        DeviceSettings: null,
        FormatVersion: 1,
        OSType: "Windows",
        OSVersion: OS_VERSION,
        RequiredPlugins: [PLUGIN_UUID],
      }),
    },
    { name: "Profiles/" },
    { name: `${root}/` },
    {
      name: `${root}/manifest.json`,
      data: json({
        Device: { Model: MK2_MODEL, UUID: idOf("device", seed) },
        Name: name,
        Pages: { Current: NO_PAGE, Default: defaultPage, Pages: [contentPage] },
        Version: "3.0",
      }),
    },
    { name: `${root}/Profiles/` },
    ...pageEntries(defaultPage, null),
    ...pageEntries(contentPage, actions(manifest, layout, seed)),
  ];
}

/** A plain ZIP with fixed timestamps: deflated files, stored folders, no extras. */
export function zip(entries: readonly ZipEntry[]): Buffer {
  const DOS_DATE_1980 = 0x21;
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const data = e.data ?? Buffer.alloc(0);
    const packed = e.data ? deflateRawSync(data) : data;
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x0800, 2);
    common.writeUInt16LE(e.data ? 8 : 0, 4);
    common.writeUInt16LE(DOS_DATE_1980, 8);
    common.writeUInt32LE(crc32(data) >>> 0, 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), common, name, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    centrals.push(
      Buffer.concat([
        Buffer.from("PK\x01\x02", "latin1"),
        Buffer.from([20, 0]),
        common,
        tail,
        name,
      ]),
    );
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/** Writes `<pluginDir>/<manifest entry name>.streamDeckProfile` for each bundled profile; returns the paths. */
export function writeBundledProfile(pluginDir: string, manifest: PluginManifest): string[] {
  return BUNDLED_PROFILES.map(({ entry }) => {
    const path = join(pluginDir, `${entry}.streamDeckProfile`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, zip(bundledProfileEntries(manifest, entry)));
    return path;
  });
}

/** Throws unless the entries read as an MK.2 profile with one 15-key content page. */
function validate(entries: readonly ZipEntry[]): void {
  const json = (n: string) => JSON.parse(entries.find((e) => e.name === n)?.data?.toString() ?? "");
  const manifestName = entries.find((e) =>
    /^Profiles\/[^/]+\.sdProfile\/manifest\.json$/.test(e.name),
  );
  if (!manifestName) throw new Error("profile manifest missing");
  const { pages } = checkProfile(json(manifestName.name), "profile");
  const root = manifestName.name.replace("/manifest.json", "");
  const page = checkPage(
    json(`${root}/Profiles/${(pages[0] ?? "").toUpperCase()}/manifest.json`),
    "content",
  );
  const count = Object.keys(page.Controllers[0]?.Actions ?? {}).length;
  if (count !== 15) throw new Error(`profile has ${count} keys, not 15`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dir = fileURLToPath(new URL(`../${PLUGIN_UUID}.sdPlugin`, import.meta.url));
  const manifest = JSON.parse(
    readFileSync(join(dir, "manifest.json"), "utf8"),
  ) as PluginManifest & {
    Profiles: { Name: string }[];
  };
  for (const { entry } of BUNDLED_PROFILES)
    if (!manifest.Profiles.some((p) => p.Name === entry))
      throw new Error(`manifest.json has no Profiles entry ${entry}`);
  for (const { entry } of BUNDLED_PROFILES) validate(bundledProfileEntries(manifest, entry));
  for (const path of writeBundledProfile(dir, manifest)) process.stdout.write(`${path}\n`);
  process.stdout.write(`validated ${BUNDLED_PROFILES.length} bundled profiles\n`);
}
