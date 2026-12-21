import { animatedIds } from "@vibetribe/core";
import { BREATH_PERIOD_MS } from "@vibetribe/deck";
import { describe, expect, it } from "vitest";
import { view } from "./helpers";

describe("reminder period", () => {
  it("equals one breath period", () => {
    // an unseen needs_input episode from -30_000 reminds for three periods after each 60 s
    const v = view({ state: "needs_input", episodeSince: -30_000, episodeSeen: false });
    const start = 60_000;
    expect(animatedIds([v], start + 3 * BREATH_PERIOD_MS - 1).has(v.id)).toBe(true);
    expect(animatedIds([v], start + 3 * BREATH_PERIOD_MS).has(v.id)).toBe(false);
  });
});
