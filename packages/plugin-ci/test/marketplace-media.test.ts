import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { describe, expect, it } from "vitest";
import { DEVICE_HEIGHT, DEVICE_WIDTH } from "../scripts/marketplace-deck";
import { STATE_TILES } from "../scripts/marketplace-gallery";
import { appIconSvg, deviceImagePath, writeMedia } from "../scripts/marketplace-media";

const repo = fileURLToPath(new URL("../../..", import.meta.url));
/** width and height from a PNG's IHDR */
const size = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];
const device = Buffer.from(
  new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${DEVICE_WIDTH / 20}" height="${DEVICE_HEIGHT / 20}"><rect width="100%" height="100%" fill="red"/></svg>`,
    { font: { loadSystemFonts: false } },
  )
    .render()
    .asPng(),
);

describe("CI marketplace media", () => {
  it("with a device image writes the thumbnail, the gallery and the 288 px icon", () => {
    const out = mkdtempSync(join(tmpdir(), "vt-ci-media-"));
    const image = join(out, "device.png");
    writeFileSync(image, device);
    const { written, skipped } = writeMedia(repo, join(out, "media"), image);
    const pictures = [
      "thumbnail.png",
      "gallery-1-pipelines.png",
      "gallery-2-states.png",
      "gallery-3-setup.png",
    ];
    expect(skipped).toBeNull();
    expect([...written].sort()).toEqual([...pictures, "icon.png"].sort());
    expect(readdirSync(join(out, "media")).sort()).toEqual([...written].sort());
    for (const name of pictures)
      expect(size(readFileSync(join(out, "media", name)))).toEqual([1920, 960]);
    expect(size(readFileSync(join(out, "media", "icon.png")))).toEqual([288, 288]);
    const thumbnail = readFileSync(join(out, "media", "thumbnail.png"));
    const gallery = readFileSync(join(out, "media", "gallery-1-pipelines.png"));
    expect(thumbnail.equals(gallery)).toBe(false);
  }, 30_000);

  it("without the device image skips only the two device images and says why", () => {
    const out = mkdtempSync(join(tmpdir(), "vt-ci-media-"));
    const missing = join(out, "no-such-device.png");
    const { written, skipped } = writeMedia(repo, join(out, "media"), missing);
    const rest = ["gallery-2-states.png", "gallery-3-setup.png", "icon.png"];
    expect([...written].sort()).toEqual(rest);
    expect(skipped?.names).toEqual(["thumbnail.png", "gallery-1-pipelines.png"]);
    expect(skipped?.reason).toContain(missing);
    expect(skipped?.reason).toContain("VIBETRIBE_DEVICE_IMAGE");
    expect(readdirSync(join(out, "media")).sort()).toEqual(rest);
  }, 30_000);

  it("the states image shows every state a pipeline can have", () => {
    const states = STATE_TILES.map(([tile]) => (tile.kind === "pipeline" ? tile.state : null));
    expect(new Set(states)).toEqual(
      new Set(["failed", "manual", "running", "success", "canceled"]),
    );
  });

  it("takes the device image from the environment, else from assets-local", () => {
    expect(deviceImagePath("/repo", { VIBETRIBE_DEVICE_IMAGE: "/x/shot.png" })).toBe("/x/shot.png");
    expect(deviceImagePath("/repo", {})).toBe(join("/repo", "assets-local", "mk2-front.png"));
  });

  it("the app icon shows the circles of CI's plugin icon and the bold word", () => {
    const logo = readFileSync(
      join(repo, "packages/plugin-ci/dev.h2k.vibetribe-ci.sdPlugin/imgs/plugin/marketplace.svg"),
      "utf8",
    );
    const circles = logo.match(/<circle [^>]*\/>/g) ?? [];
    expect(circles.length).toBeGreaterThan(0);
    const svg = appIconSvg(logo);
    for (const c of circles) expect(svg).toContain(c);
    expect(svg).toMatch(/font-weight="bold"[^>]*>VibeTribe</);
    expect(svg).toContain('width="288" height="288"');
  });
});
