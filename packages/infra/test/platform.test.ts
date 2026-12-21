import { describe, expect, it } from "vitest";
import { dataDirOf } from "../src/log";
import { dataDirFor, macDataDirOf, platformOf } from "../src/platform";

describe("platformOf", () => {
  it("chooses by the node platform", () => {
    expect(platformOf("darwin", {})).toEqual({ platform: "mac", warning: null });
    expect(platformOf("linux", {})).toEqual({ platform: "windows", warning: null });
    expect(platformOf("win32", {})).toEqual({ platform: "windows", warning: null });
  });

  it("lets VIBETRIBE_PLATFORM override", () => {
    expect(platformOf("linux", { VIBETRIBE_PLATFORM: "mac" })).toEqual({
      platform: "mac",
      warning: null,
    });
    expect(platformOf("darwin", { VIBETRIBE_PLATFORM: "windows" })).toEqual({
      platform: "windows",
      warning: null,
    });
  });

  it("warns about another value and falls back to the automatic choice", () => {
    const r = platformOf("darwin", { VIBETRIBE_PLATFORM: "beos" });
    expect(r.platform).toBe("mac");
    expect(r.warning).toContain("VIBETRIBE_PLATFORM");
    expect(r.warning).toContain("beos");
  });

  it("treats an empty value as unset", () => {
    expect(platformOf("linux", { VIBETRIBE_PLATFORM: "" })).toEqual({
      platform: "windows",
      warning: null,
    });
  });
});

describe("data folder", () => {
  it("uses Application Support on the Mac", () => {
    expect(macDataDirOf("/Users/x")).toBe("/Users/x/Library/Application Support/vibetribe");
    expect(dataDirFor("mac", {}, "/Users/x")).toBe(
      "/Users/x/Library/Application Support/vibetribe",
    );
  });

  it("keeps the Windows folder unchanged", () => {
    expect(dataDirFor("windows", { APPDATA: "/r" }, "/h")).toBe(dataDirOf({ APPDATA: "/r" }, "/h"));
  });
});
