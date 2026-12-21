import { describe, expect, it } from "vitest";
import { type AnyTile, renderAny as render } from "../scripts/render-any";
import { GALLERY_SAMPLES } from "../scripts/samples";
import { VARIANTS } from "../src/variant";

const FAMILY_KINDS: readonly AnyTile["kind"][] = [
  "pipeline",
  "pipelines",
  "home",
  "back",
  "credits",
];

/** Pins the pipeline, home, back and credits tiles; they must stay byte-identical when the renderer is split. */
const PINNED = GALLERY_SAMPLES.filter(([, tile]) => FAMILY_KINDS.includes(tile.kind));

describe("pipeline, home, back and credits images", () => {
  it("has a sample to pin for every kind", () => {
    expect(new Set(PINNED.map(([, tile]) => tile.kind))).toEqual(new Set(FAMILY_KINDS));
  });

  for (const variant of VARIANTS) {
    describe(variant, () => {
      for (const [name, tile] of PINNED) {
        it(name, async () => {
          await expect(render(tile, { variant })).toMatchFileSnapshot(
            `__snapshots__/families/${variant}/${name}.svg`,
          );
        });
      }
    });
  }
});
