import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { Resvg } from "@resvg/resvg-js";

/**
 * DejaVu Sans as the tiles name it. The two files are loaded directly when a known folder holds
 * both (Debian/Ubuntu package, macOS font folders, Homebrew; 5x faster than a system font scan);
 * otherwise resvg searches the system fonts.
 */
export function dejavuDir(home: string, exists: (p: string) => boolean): string | null {
  const dirs = [
    "/usr/share/fonts/truetype/dejavu",
    `${home}/Library/Fonts`,
    "/Library/Fonts",
    "/opt/homebrew/share/fonts/dejavu",
  ];
  return (
    dirs.find((d) => ["DejaVuSans.ttf", "DejaVuSans-Bold.ttf"].every((f) => exists(`${d}/${f}`))) ??
    null
  );
}

const DIR = dejavuDir(homedir(), existsSync);
export const HAS_DEJAVU = DIR !== null;
const FONT = DIR
  ? {
      fontFiles: [`${DIR}/DejaVuSans.ttf`, `${DIR}/DejaVuSans-Bold.ttf`],
      loadSystemFonts: false,
      defaultFontFamily: "DejaVu Sans",
    }
  : { loadSystemFonts: true, defaultFontFamily: "DejaVu Sans" };

/** A tile-sized canvas without the ground, so a bounding box is the fragment alone. */
const bare = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">${body}</svg>`;

function rasterize(svg: string, width = 144): Resvg {
  return new Resvg(svg, { fitTo: { mode: "width", value: width }, font: FONT });
}

export function svgToPng(svg: string, width = 144): Buffer {
  return rasterize(svg, width).render().asPng();
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Bounding box of one SVG fragment (a `<text>`, a glyph `<g>`), rendered alone; null if empty. */
export function boxOf(fragment: string): Box | null {
  const b = rasterize(bare(fragment)).getBBox();
  return b ? { x: b.x, y: b.y, width: b.width, height: b.height } : null;
}

/** Premultiplied RGBA pixels of the rendered SVG. */
export function renderPixels(svg: string, width = 144): Buffer {
  return rasterize(svg, width).render().pixels;
}
