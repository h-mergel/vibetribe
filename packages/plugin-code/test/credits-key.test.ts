import { describe, expect, it } from "vitest";
import type { KeyPlacement } from "../src/deck/keys";
import { isAllowedWebUrl, PLATFORM_DASHBOARD_URL } from "../src/web";
import { deckHarness, hubState, T0 } from "./helpers";

const key: KeyPlacement = { id: "api", role: "credits", device: "mk2", row: 0, column: 0 };

describe("API credits key", () => {
  it("shows its tile and opens the dashboard on a short press only", () => {
    const { d, svgOf } = deckHarness({ keys: [key], max: 100 });
    d.update(hubState(), [], T0);
    d.tick(T0);
    expect(svgOf("api")).toContain(">Credits<");
    expect(d.press("api", "short", T0)).toEqual([{ type: "open_credits" }]);
    expect(d.press("api", "long", T0)).toEqual([]);
  });

  it("the platform dashboard is an allowed page", () => {
    expect(PLATFORM_DASHBOARD_URL).toBe("https://platform.claude.com/dashboard");
    expect(isAllowedWebUrl(PLATFORM_DASHBOARD_URL)).toBe(true);
  });
});
