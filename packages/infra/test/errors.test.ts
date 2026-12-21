import { describe, expect, it } from "vitest";
import { errorName } from "../src/errors";

describe("errorName", () => {
  it("gives an error's name, never its message", () => {
    expect(errorName(new TypeError("https://gitlab.example.com/secret"))).toBe("TypeError");
  });

  it.each([
    ["a string", "https://gitlab.example.com", "string"],
    ["null", null, "object"],
    ["undefined", undefined, "undefined"],
  ])("gives the type of %s", (_name, value, type) => {
    expect(errorName(value)).toBe(type);
  });
});
