import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packagesDir = join(root, "packages");

const ALLOWED: Record<string, readonly string[]> = {
  core: [],
  infra: [],
  protocol: [],
  reporter: ["protocol"],
  deck: ["infra"],
  pipelines: ["infra"],
  render: ["core"],
  hub: ["core", "protocol", "infra"],
  "plugin-ci": ["deck", "infra", "pipelines", "render"],
  "plugin-code": ["core", "protocol", "infra", "deck", "hub", "render", "reporter"],
};

interface Source {
  pkg: string;
  area: "src" | "scripts" | "test";
  file: string;
  rel: string;
  text: string;
}

function walk(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  return entries.flatMap((name) => {
    const full = join(dir, name);
    if (name === "node_modules") return [];
    return statSync(full).isDirectory() ? walk(full) : full.endsWith(".ts") ? [full] : [];
  });
}

const sources: Source[] = readdirSync(packagesDir).flatMap((pkg) =>
  (["src", "scripts", "test"] as const).flatMap((area) =>
    walk(join(packagesDir, pkg, area)).map((file) => ({
      pkg,
      area,
      file,
      rel: relative(root, file).split(sep).join("/"),
      text: readFileSync(file, "utf8"),
    })),
  ),
);

const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;

function specifiers(text: string): string[] {
  return [...text.matchAll(SPECIFIER)].map((m) => m[1] as string);
}

function workspaceTarget(spec: string): string | undefined {
  return /^@vibetribe\/([^/]+)/.exec(spec)?.[1];
}

/**
 * Absolute path a specifier points at, with the extension left as written. A specifier naming the
 * source's own package (`@vibetribe/render/sessions`) resolves through that package's `exports`,
 * so it counts like the relative path it stands for.
 */
function resolved(source: Source, spec: string): string {
  const own = `@vibetribe/${source.pkg}`;
  if (spec === own || spec.startsWith(`${own}/`)) {
    const manifest = JSON.parse(
      readFileSync(join(packagesDir, source.pkg, "package.json"), "utf8"),
    ) as { exports: Record<string, string> };
    const target = manifest.exports[spec === own ? "." : `.${spec.slice(own.length)}`];
    if (target === undefined) throw new Error(`${source.rel}: ${spec} is not in the exports`);
    return resolve(packagesDir, source.pkg, target);
  }
  return resolve(dirname(source.file), spec);
}

function isLocal(source: Source, spec: string): boolean {
  const own = `@vibetribe/${source.pkg}`;
  return spec.startsWith(".") || spec === own || spec.startsWith(`${own}/`);
}

describe("package boundaries", () => {
  it("scans every package", () => {
    expect(new Set(sources.map((s) => s.pkg))).toEqual(new Set(Object.keys(ALLOWED)));
  });

  it("each package imports only what its row allows", () => {
    const violations: string[] = [];
    for (const source of sources) {
      const allowed = ALLOWED[source.pkg] ?? [];
      for (const spec of specifiers(source.text)) {
        const target = workspaceTarget(spec);
        if (target !== undefined && target !== source.pkg && !allowed.includes(target)) {
          violations.push(`${source.rel} imports ${spec}`);
        }
        if (spec.startsWith(".")) {
          const target = resolved(source, spec);
          const inside = target.startsWith(join(packagesDir, source.pkg) + sep);
          const repoTestHelper = target.startsWith(join(root, "test") + sep);
          if (!inside && !repoTestHelper)
            violations.push(`${source.rel} reaches outside its package with ${spec}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("only render sessions imports core", () => {
    const violations = sources
      .filter(
        (s) =>
          s.pkg === "render" &&
          s.area === "src" &&
          !s.rel.startsWith("packages/render/src/sessions/"),
      )
      .filter((s) => specifiers(s.text).some((spec) => workspaceTarget(spec) === "core"))
      .map((s) => s.rel);
    expect(violations).toEqual([]);
  });

  it("plugin imports reporter only through reporter/setup", () => {
    const violations = sources
      .filter((s) => s.pkg === "plugin-code")
      .flatMap((s) =>
        specifiers(s.text)
          .filter(
            (spec) => workspaceTarget(spec) === "reporter" && spec !== "@vibetribe/reporter/setup",
          )
          .map((spec) => `${s.rel} imports ${spec}`),
      );
    expect(violations).toEqual([]);
  });

  it("each plugin imports shared and its own render family; build entries only in scripts and tests", () => {
    const family: Record<string, string> = { "plugin-code": "sessions", "plugin-ci": "pipelines" };
    const buildOnly = [
      "@vibetribe/render/png",
      "@vibetribe/render/raster",
      "@vibetribe/deck/profile",
    ];
    const violations = sources
      .filter((s) => family[s.pkg] !== undefined)
      .flatMap((s) => {
        const allowed = [
          "@vibetribe/deck",
          "@vibetribe/render",
          `@vibetribe/render/${family[s.pkg]}`,
        ];
        if (s.area !== "src") allowed.push(...buildOnly);
        return specifiers(s.text)
          .filter((spec) => ["deck", "render"].includes(workspaceTarget(spec) ?? ""))
          .filter((spec) => !allowed.includes(spec))
          .map((spec) => `${s.rel} imports ${spec}`);
      });
    expect(violations).toEqual([]);
  });

  it("render sessions and pipelines never import each other, and shared imports neither", () => {
    const area = (rel: string): "sessions" | "pipelines" | "shared" => {
      const inner = rel.slice("packages/render/src/".length);
      if (inner.startsWith("sessions/")) return "sessions";
      if (inner.startsWith("pipelines/")) return "pipelines";
      return "shared";
    };
    const violations: string[] = [];
    for (const source of sources.filter((s) => s.pkg === "render" && s.area === "src")) {
      const from = area(source.rel);
      for (const spec of specifiers(source.text).filter((p) => isLocal(source, p))) {
        const to = area(relative(root, resolved(source, spec)).split(sep).join("/"));
        const bad = to !== "shared" && to !== from;
        const sharedLeak = from === "shared" && to !== "shared";
        if (bad || sharedLeak) violations.push(`${source.rel} (${from}) imports ${spec} (${to})`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("the pipeline domain imports no adapter and no node module", () => {
    const violations = sources
      .filter((s) => s.rel.startsWith("packages/pipelines/src/domain/"))
      .flatMap((s) =>
        specifiers(s.text)
          .filter((spec) => spec.startsWith("node:") || /(^|\/)gitlab\//.test(spec))
          .map((spec) => `${s.rel} imports ${spec}`),
      );
    expect(violations).toEqual([]);
  });

  it("core and the pipeline domain never read the clock", () => {
    const violations = sources
      .filter(
        (s) =>
          s.rel.startsWith("packages/core/src/") ||
          s.rel.startsWith("packages/pipelines/src/domain/"),
      )
      .filter((s) => s.text.includes("Date.now("))
      .map((s) => s.rel);
    expect(violations).toEqual([]);
  });

  it("only the device table, the layouts and the profile lookup know device types", () => {
    const allowedFiles = new Set([
      "packages/deck/src/devices.ts",
      "packages/deck/src/bundled-profile.ts",
      "packages/plugin-code/src/layouts.ts",
      "packages/plugin-ci/src/layouts.ts",
      "packages/plugin-code/scripts/profile-layout.ts",
    ]);
    const violations = sources
      .filter((s) => s.area !== "test" && !allowedFiles.has(s.rel))
      .filter((s) => /deviceType\s*===|\bDeviceType\b|20GBL9901/.test(s.text))
      .map((s) => s.rel);
    expect(violations).toEqual([]);
  });
});
