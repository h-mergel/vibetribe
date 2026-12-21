import { describe, expect, it } from "vitest";
import { renderSession as render } from "../src/sessions/render";
import { C } from "../src/theme";
import { VARIANTS } from "../src/variant";

describe("API credits key", () => {
  it.each(VARIANTS)("says API and Credits with an open-page arrow (%s)", (variant) => {
    const svg = render({ kind: "credits" }, { variant });
    expect(svg).toContain(">API<");
    expect(svg).toContain(">Credits<");
    expect(svg).toContain('id="vt-open-glyph"');
    expect(svg).toContain(`fill="${C.ink}"`);
  });
});
