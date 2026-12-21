import { describe, expect, it } from "vitest";
import { windowsHome } from "../src/wsl";

const wsl = { WSL_DISTRO_NAME: "Ubuntu" };
const exec = (file: string, args: string[]): string => {
  if (file === "cmd.exe") return "C:\\Users\\h2k\r\n";
  if (file === "wslpath") return `/mnt/c/Users/h2k for ${args.join(" ")}\n`;
  throw new Error(file);
};

describe("windowsHome", () => {
  it("asks cmd.exe for %USERPROFILE% and wslpath for its Linux path", () => {
    expect(windowsHome({ platform: "linux", env: wsl, exec })).toBe(
      "/mnt/c/Users/h2k for -u C:\\Users\\h2k",
    );
  });

  it.each([
    ["outside Linux", { platform: "darwin", env: wsl, exec }],
    ["outside WSL", { platform: "linux", env: {}, exec }],
    [
      "when cmd.exe fails",
      {
        platform: "linux",
        env: wsl,
        exec: () => {
          throw new Error("no interop");
        },
      },
    ],
    [
      "when %USERPROFILE% is not expanded",
      { platform: "linux", env: wsl, exec: () => "%USERPROFILE%\r\n" },
    ],
  ])("throws %s", (_name, deps) => {
    expect(() => windowsHome(deps)).toThrow("run this in WSL with Windows interop");
  });
});
