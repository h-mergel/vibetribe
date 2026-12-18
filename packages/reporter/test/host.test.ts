import { describe, expect, it } from "vitest";
import { detectHost } from "../src/host";

describe("detectHost", () => {
  it("detects windows, wsl and mac", () => {
    expect(detectHost("win32", {}, "PC", null)).toEqual({
      os: "windows",
      distro: null,
      hostname: "PC",
    });
    expect(detectHost("linux", { WSL_DISTRO_NAME: "Ubuntu" }, "PC", null)).toEqual({
      os: "wsl",
      distro: "Ubuntu",
      hostname: "PC",
    });
    expect(detectHost("darwin", {}, "mbp", null)).toEqual({
      os: "mac",
      distro: null,
      hostname: "mbp",
    });
  });

  it("does not support plain linux in v1", () => {
    expect(detectHost("linux", {}, "box", null)).toBeNull();
  });

  it("takes the recorded distribution where WSL_DISTRO_NAME is missing, e.g. in a background server", () => {
    const wsl = (distro: string) => ({ os: "wsl", distro, hostname: "PC" });
    expect(detectHost("linux", {}, "PC", "Debian")).toEqual(wsl("Debian"));
    expect(detectHost("linux", { WSL_DISTRO_NAME: "" }, "PC", "Debian")).toEqual(wsl("Debian"));
    expect(detectHost("linux", { WSL_DISTRO_NAME: "Ubuntu" }, "PC", "Debian")).toEqual(
      wsl("Ubuntu"),
    );
  });
});
