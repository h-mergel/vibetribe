import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { svgToPng } from "@vibetribe/render/png";
import { decodePng, encodePng, type Raster, shrinkToWidth } from "@vibetribe/render/raster";
import { composeDeck, DEVICE_BOX, DEVICE_HEIGHT, DEVICE_WIDTH } from "./marketplace-deck";
import { setupGallerySvg, statesGallerySvg } from "./marketplace-gallery";

/** Maker Console: the app icon is a 288×288 PNG; thumbnail and gallery images are 1920×960. */
const ICON_SIZE = 288;
const GALLERY_WIDTH = 1920;
const GALLERY_HEIGHT = 960;
const BACKGROUND = "#0E1116";
const MUTED = "#9AA3AD";
const TEXT = "#E6E9ED";

const THUMBNAIL = "thumbnail.png";
const PIPELINES_IMAGE = "gallery-1-pipelines.png";
const STATES_IMAGE = "gallery-2-states.png";
const SETUP_IMAGE = "gallery-3-setup.png";

const canvas = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${GALLERY_WIDTH}" height="${GALLERY_HEIGHT}" font-family="DejaVu Sans">` +
  `<rect width="${GALLERY_WIDTH}" height="${GALLERY_HEIGHT}" fill="${BACKGROUND}"/>${body}</svg>`;

/** The deck at exactly its output size, with the device's left and top edge at (`left`, `top`). */
function deviceImage(deck: Raster, left: number, top: number, width: number): string {
  const scale = width / (DEVICE_BOX.right - DEVICE_BOX.left);
  const pixels = Math.round(DEVICE_WIDTH * scale);
  const png = encodePng(shrinkToWidth(deck, pixels));
  return (
    `<image href="data:image/png;base64,${png.toString("base64")}" ` +
    `x="${Math.round(left - DEVICE_BOX.left * scale)}" y="${Math.round(top - DEVICE_BOX.top * scale)}" ` +
    `width="${pixels}" height="${Math.round(DEVICE_HEIGHT * scale)}"/>`
  );
}

/** The device large, the name and one line beside it. */
export function thumbnailSvg(deck: Raster): string {
  return canvas(`
  <text x="64" y="400" font-size="86" font-weight="bold" fill="#FFFFFF">VibeTribe CI</text>
  <text x="66" y="466" font-size="35" fill="${TEXT}">See which pipeline broke.</text>
  <text x="66" y="512" font-size="35" fill="${TEXT}">One press opens the failed job.</text>
  ${deviceImage(deck, 700, 96, 1160)}`);
}

/** The ready-made profile on the device, with what the plugin does beside it. */
export function pipelinesGallerySvg(deck: Raster): string {
  return canvas(`
  <text x="64" y="300" font-size="60" font-weight="bold" fill="#FFFFFF">GitLab pipelines</text>
  <text x="66" y="352" font-size="30" fill="${MUTED}">One key per pipeline</text>
  <text x="66" y="460" font-size="32" fill="${TEXT}">Your main branches and</text>
  <text x="66" y="502" font-size="32" fill="${TEXT}">your own pipelines.</text>
  <text x="66" y="580" font-size="32" fill="${TEXT}">Red until it is green again.</text>
  <text x="66" y="658" font-size="32" fill="${TEXT}">One press opens</text>
  <text x="66" y="700" font-size="32" fill="${TEXT}">the failed job.</text>
  ${deviceImage(deck, 700, 150, 1160)}`);
}

/** The Maker Console icon: the circle of the plugin icon above the bold name. */
export function appIconSvg(pluginIcon: string): string {
  const circle = pluginIcon.match(/<circle [^>]*\/>/g)?.join("") ?? "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${ICON_SIZE}" height="${ICON_SIZE}" viewBox="0 0 ${ICON_SIZE} ${ICON_SIZE}">
  <rect width="${ICON_SIZE}" height="${ICON_SIZE}" rx="48" fill="${BACKGROUND}"/>
  <g transform="translate(46 8) scale(1.36)">${circle}</g>
  <text x="144" y="256" font-family="DejaVu Sans" font-size="44" font-weight="bold" fill="#FFFFFF" text-anchor="middle">VibeTribe</text>
</svg>`;
}

/** Not in git: the official picture has no licence text that would allow publishing it. */
export function deviceImagePath(repo: string, env: NodeJS.ProcessEnv): string {
  return env.VIBETRIBE_DEVICE_IMAGE ?? join(repo, "assets-local", "mk2-front.png");
}

export interface Media {
  written: string[];
  skipped: { names: string[]; reason: string } | null;
}

/** Writes the Maker Console media for the listing into `out`. */
export function writeMedia(repo: string, out: string, deviceImageFile: string): Media {
  mkdirSync(out, { recursive: true });
  const write = (name: string, png: Buffer): string => {
    writeFileSync(join(out, name), png);
    return name;
  };
  const logo = join(
    repo,
    "packages",
    "plugin-ci",
    "dev.h2k.vibetribe-ci.sdPlugin",
    "imgs",
    "plugin",
  );
  const always = [
    write(STATES_IMAGE, svgToPng(statesGallerySvg(), GALLERY_WIDTH)),
    write(SETUP_IMAGE, svgToPng(setupGallerySvg(), GALLERY_WIDTH)),
    write(
      "icon.png",
      svgToPng(appIconSvg(readFileSync(join(logo, "marketplace.svg"), "utf8")), ICON_SIZE),
    ),
  ];
  if (!existsSync(deviceImageFile))
    return {
      written: always,
      skipped: {
        names: [THUMBNAIL, PIPELINES_IMAGE],
        reason: `no device image at ${deviceImageFile} (set VIBETRIBE_DEVICE_IMAGE or copy it there)`,
      },
    };
  const deck = composeDeck(decodePng(readFileSync(deviceImageFile)));
  return {
    written: [
      write(THUMBNAIL, svgToPng(thumbnailSvg(deck), GALLERY_WIDTH)),
      write(PIPELINES_IMAGE, svgToPng(pipelinesGallerySvg(deck), GALLERY_WIDTH)),
      ...always,
    ],
    skipped: null,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const repo = process.cwd();
  const out = resolve(process.argv[2] ?? "dist/dev.h2k.vibetribe-ci/marketplace");
  const { written, skipped } = writeMedia(repo, out, deviceImagePath(repo, process.env));
  for (const name of written) process.stdout.write(`${join(out, name)}\n`);
  if (skipped) process.stdout.write(`skipped ${skipped.names.join(", ")}: ${skipped.reason}\n`);
}
