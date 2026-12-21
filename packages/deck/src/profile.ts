/**
 * The plugin-independent part of the `.streamDeckProfile` writer, in the structure of a profile
 * exported by Stream Deck 7: a ZIP with package.json and
 * Profiles/<ID>.sdProfile/{manifest.json,Profiles/<PAGE>/manifest.json,…/Images/}. Build scripts
 * only: this entry is not part of the package index, so the plugin bundles never pull in
 * node:zlib or node:crypto. The same declarations always give the same bytes.
 */
import { createHash } from "node:crypto";
import { crc32, deflateRawSync } from "node:zlib";
import type { BundledProfile } from "./bundled-profile";
import { deviceOfType } from "./devices";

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

/** What the profile needs to know about its plugin. */
export interface ProfilePlugin<Key extends string> {
  pluginUuid: string;
  /** The action UUID for every key role. */
  actionUuids: Readonly<Record<Key, string>>;
  /** The role a `back` key stands for. */
  backRole: Key;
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

function actions<Key extends string>(
  plugin: ProfilePlugin<Key>,
  manifest: PluginManifest,
  layout: BundledProfile<Key>["layout"],
  prefix: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [row, keys] of layout.entries())
    for (const [column, key] of keys.entries()) {
      const place = `${column},${row}`;
      const back = key === "back";
      const uuid = plugin.actionUuids[back ? plugin.backRole : key];
      const name = manifest.Actions.find((a) => a.UUID === uuid)?.Name;
      if (!name) throw new Error(`${uuid} is not in the manifest`);
      out[place] = {
        ActionID: idOf(`key-${place}`, prefix),
        LinkedTitle: true,
        Name: name,
        Plugin: { Name: manifest.Name, UUID: plugin.pluginUuid, Version: manifest.Version },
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

/** The zip entries of the profile `spec` for the plugin's manifest. */
export function profileEntries<Key extends string>(
  plugin: ProfilePlugin<Key>,
  manifest: PluginManifest,
  spec: BundledProfile<Key>,
): ZipEntry[] {
  const { entry, seed, layout, displayName: name } = spec;
  const model = deviceOfType(spec.deviceType)?.model;
  if (!model) throw new Error(`${entry} has no device in the table`);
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
        DeviceModel: model,
        DeviceSettings: null,
        FormatVersion: 1,
        OSType: "Windows",
        OSVersion: OS_VERSION,
        RequiredPlugins: [plugin.pluginUuid],
      }),
    },
    { name: "Profiles/" },
    { name: `${root}/` },
    {
      name: `${root}/manifest.json`,
      data: json({
        Device: { Model: model, UUID: idOf("device", seed) },
        Name: name,
        Pages: { Current: NO_PAGE, Default: defaultPage, Pages: [contentPage] },
        Version: "3.0",
      }),
    },
    { name: `${root}/Profiles/` },
    ...pageEntries(defaultPage, null),
    ...pageEntries(contentPage, actions(plugin, manifest, layout, seed)),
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
