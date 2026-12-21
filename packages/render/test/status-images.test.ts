import { describe, expect, it } from "vitest";
import { renderAny as render } from "../scripts/render-any";
import { GALLERY_SAMPLES } from "../scripts/samples";
import { VARIANTS } from "../src/variant";

/** Pins today's status and slot images; they must stay byte-identical when the status renderer changes. */
const PINNED = GALLERY_SAMPLES.filter(([, tile]) => tile.kind === "status" || tile.kind === "slot");

describe("status and slot images", () => {
  it("has samples to pin", () => {
    expect(PINNED.length).toBeGreaterThan(0);
  });

  for (const variant of VARIANTS) {
    describe(variant, () => {
      for (const [name, tile] of PINNED) {
        it(name, async () => {
          await expect(render(tile, { variant })).toMatchFileSnapshot(
            `__snapshots__/${variant}/${name}.svg`,
          );
        });
      }
    });
  }
});
