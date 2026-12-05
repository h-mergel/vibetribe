import { describe, expect, it } from "vitest";
import { VARIANTS } from "../src/model";
import { render } from "../src/render";
import { C } from "../src/theme";

describe("API credits key", () => {
  it.each(VARIANTS)("says API and Credits with an open-page arrow (%s)", (variant) => {
    const svg = render({ kind: "credits" }, { variant });
    expect(svg).toContain(">API<");
    expect(svg).toContain(">Credits<");
    expect(svg).toContain('id="vt-open-glyph"');
    expect(svg).toContain(`fill="${C.ink}"`);
  });
});
