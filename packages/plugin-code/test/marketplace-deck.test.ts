import type { Quad, Raster } from "@vibetribe/render/raster";
import { describe, expect, it } from "vitest";
import {
  composeDeck,
  DECK_TILES,
  DEVICE_HEIGHT,
  DEVICE_WIDTH,
  keyQuad,
} from "../scripts/marketplace-deck";

const solid = (width: number, height: number, rgba: readonly number[]): Raster => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = rgba[i % 4] ?? 0;
  return { width, height, data };
};
const at = (r: Raster, x: number, y: number): number[] => [
  ...r.data.subarray(
    (Math.floor(y) * r.width + Math.floor(x)) * 4,
    (Math.floor(y) * r.width + Math.floor(x) + 1) * 4,
  ),
];
const GREY = [40, 40, 42, 255];

describe("composeDeck", () => {
  const device = solid(DEVICE_WIDTH / 10, DEVICE_HEIGHT / 10, GREY);
  const deck = composeDeck(device);
  const centre = (q: Quad) => [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2] as const;

  it("has a tile for each of the 15 keys", () => {
    expect(DECK_TILES).toHaveLength(15);
  });

  it("shows the keys of the ready-made profile and every session state", () => {
    expect(DECK_TILES.slice(0, 6).map((t) => t.kind)).toEqual([
      "back",
      "inbox",
      "limit",
      "limit",
      "extra",
      "status",
    ]);
    expect(DECK_TILES.slice(6).map((t) => (t.kind === "slot" ? t.state : t.kind))).toEqual([
      "needs_permission",
      "needs_input",
      "error",
      "done_unseen",
      "throttled",
      "working",
      "background",
      "idle",
      "no_signal",
    ]);
  });

  it("puts tile pixels on all 15 keys, each spot shows the tile and not the device", () => {
    for (let row = 0; row < 3; row++)
      for (let column = 0; column < 5; column++) {
        const [x, y] = centre(keyQuad(device.width, device.height, column, row));
        expect(at(deck, x, y)).not.toEqual(GREY);
      }
  });

  it("leaves the body untouched: every pixel off the keys equals the device image", () => {
    const quads: Quad[] = [];
    for (let row = 0; row < 3; row++)
      for (let column = 0; column < 5; column++)
        quads.push(keyQuad(device.width, device.height, column, row));
    const onSomeKey = (x: number, y: number) =>
      quads.some(
        (q) =>
          x >= Math.min(q[0][0], q[3][0]) - 1 &&
          x <= Math.max(q[1][0], q[2][0]) + 1 &&
          y >= q[0][1] - 1 &&
          y <= q[2][1] + 1,
      );
    let body = 0;
    for (let y = 0; y < device.height; y++)
      for (let x = 0; x < device.width; x++) {
        if (onSomeKey(x, y)) continue;
        body++;
        expect(at(deck, x, y)).toEqual(GREY);
      }
    expect(body).toBeGreaterThan(device.width * device.height * 0.7);
  }, 30_000); // compares every pixel: over 5 s on a busy machine

  it("does not change the image it was given", () => {
    expect(at(device, device.width / 2, device.height / 2)).toEqual(GREY);
    const [x, y] = centre(keyQuad(device.width, device.height, 2, 1));
    expect(at(device, x, y)).toEqual(GREY);
  });

  it("refuses an image of another shape", () => {
    expect(() => composeDeck(solid(40, 40, GREY))).toThrow(/3:2/);
  });
});
