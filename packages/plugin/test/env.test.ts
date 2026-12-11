import { describe, expect, it } from "vitest";
import { parseMaxFrames, parseVariant } from "../src/env";

describe("plugin environment", () => {
  it("parseVariant takes compact (any case, trimmed) and falls back to comfortable", () => {
    expect(parseVariant(undefined)).toBe("comfortable");
    expect(parseVariant("compact")).toBe("compact");
    expect(parseVariant(" Compact ")).toBe("compact");
    expect(parseVariant("comfortable")).toBe("comfortable");
    expect(parseVariant("dense")).toBe("comfortable");
  });

  it("parseMaxFrames accepts 1..100 and defaults to 10", () => {
    expect(parseMaxFrames(undefined)).toBe(10);
    expect(parseMaxFrames("25")).toBe(25);
    expect(parseMaxFrames("0")).toBe(10);
    expect(parseMaxFrames("1000")).toBe(10);
    expect(parseMaxFrames("x")).toBe(10);
    expect(parseMaxFrames(" 25")).toBe(10);
    expect(parseMaxFrames("1e1")).toBe(10);
  });
});
