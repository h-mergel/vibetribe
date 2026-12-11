import { describe, expect, it } from "vitest";
import {
  decodeWslOutput,
  type ExecEnv,
  type ExecFileUtf8,
  execWithEnv,
  macStartTimes,
  parseCimRows,
  parseDefaultDistro,
  parseRunningDistros,
  wslDefaultDistro,
} from "../src/sessions/ports";

describe("parseCimRows (PowerShell 5.1 ConvertTo-Json)", () => {
  it("parses an array, a single object and empty output", () => {
    const two =
      '[{"ProcessId":100,"CreationDate":"\\/Date(1791624889863)\\/"},{"ProcessId":7,"CreationDate":"\\/Date(5)\\/"}]';
    expect(parseCimRows(two)).toEqual(
      new Map([
        [100, 1_791_624_889_863],
        [7, 5],
      ]),
    );
    expect(parseCimRows('{"ProcessId":100,"CreationDate":"\\/Date(42)\\/"}')).toEqual(
      new Map([[100, 42]]),
    );
    expect(parseCimRows("")).toEqual(new Map());
    expect(parseCimRows("  \r\n")).toEqual(new Map());
  });

  it("skips rows without a date and survives garbage", () => {
    expect(parseCimRows('[{"ProcessId":1},{"ProcessId":2,"CreationDate":null}]')).toEqual(
      new Map(),
    );
    expect(parseCimRows("not json")).toEqual(new Map());
  });
});

describe("parseRunningDistros (wsl -l --running --quiet, decoded)", () => {
  it("splits lines, trims and drops empties and NULs", () => {
    expect(parseRunningDistros("Ubuntu\r\ndocker-desktop\r\n\r\n")).toEqual([
      "Ubuntu",
      "docker-desktop",
    ]);
    expect(parseRunningDistros("﻿Ubuntu\0\r\n")).toEqual(["Ubuntu"]);
    expect(parseRunningDistros("")).toEqual([]);
  });
});

describe("default WSL distribution (wsl -l -v, decoded)", () => {
  const LIST =
    "  NAME              STATE           VERSION\r\n* Ubuntu-24.04      Stopped         2\r\n  docker-desktop    Running         2\r\n";

  it("takes the row marked with a star, in any language", () => {
    expect(parseDefaultDistro(LIST)).toBe("Ubuntu-24.04");
    expect(parseDefaultDistro(LIST.replace("STATE", "ZUSTAND").replace("Stopped", "Beendet"))).toBe(
      "Ubuntu-24.04",
    );
  });

  it("is null without a marked row: no distribution or a WSL that is not installed", () => {
    expect(
      parseDefaultDistro("  NAME   STATE   VERSION\r\n  docker-desktop  Running  2\r\n"),
    ).toBeNull();
    expect(
      parseDefaultDistro("Windows Subsystem for Linux has no installed distributions.\r\n"),
    ).toBeNull();
    expect(parseDefaultDistro("")).toBeNull();
  });

  it("takes Docker Desktop's distribution as the default for none", () => {
    expect(
      parseDefaultDistro(
        LIST.replace("* Ubuntu-24.04", "  Ubuntu-24.04").replace(
          "  docker-desktop",
          "* docker-desktop",
        ),
      ),
    ).toBeNull();
  });

  it("reads wsl.exe in UTF-16LE and, with WSL_UTF8=1, in UTF-8", () => {
    expect(parseDefaultDistro(decodeWslOutput(Buffer.from(LIST, "utf16le")))).toBe("Ubuntu-24.04");
    expect(parseDefaultDistro(decodeWslOutput(Buffer.from(LIST, "utf8")))).toBe("Ubuntu-24.04");
  });

  it("wslDefaultDistro answers null when wsl.exe fails", async () => {
    expect(await wslDefaultDistro(async () => LIST)).toBe("Ubuntu-24.04");
    expect(await wslDefaultDistro(() => Promise.reject(new Error("ENOENT")))).toBeNull();
  });
});

describe("macStartTimes (ps -o pid=,lstart=)", () => {
  function fakeExec(out: string | Error) {
    const calls: { file: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
    const exec: ExecEnv = async (file, args, env) => {
      calls.push({ file, args, env });
      if (out instanceof Error) throw out;
      return out;
    };
    return { exec, calls };
  }

  it("asks /bin/ps in the C locale and UTC, keeping the rest of the environment", async () => {
    const { exec, calls } = fakeExec("");
    await macStartTimes([12, 345.7], exec, { LANG: "de_DE.UTF-8" });
    expect(calls).toEqual([
      {
        file: "/bin/ps",
        args: ["-o", "pid=,lstart=", "-p", "12,345"],
        env: { LANG: "de_DE.UTF-8", LC_ALL: "C", TZ: "UTC" },
      },
    ]);
  });

  it("parses each line, trimming only the ends and keeping inner spaces", async () => {
    const { exec } = fakeExec(
      "   12 Sun Dec  6 18:48:07 2026   \n  345 Mon Dec  7 09:01:02 2026\n",
    );
    expect(await macStartTimes([12, 345], exec, {})).toEqual(
      new Map([
        [12, "Sun Dec  6 18:48:07 2026"],
        [345, "Mon Dec  7 09:01:02 2026"],
      ]),
    );
  });

  it("passes a failing ps on to the caller", async () => {
    const { exec } = fakeExec(Object.assign(new Error("boom"), { code: "ENOENT" }));
    await expect(macStartTimes([12], exec, {})).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("answers an empty map when ps finds none of the pids (exit 1, no output)", async () => {
    const { exec } = fakeExec(Object.assign(new Error("exit 1"), { code: 1, stdout: "" }));
    expect(await macStartTimes([99998], exec, {})).toEqual(new Map());
  });

  it("still rejects exit 1 with output or an error message", async () => {
    for (const extra of [{ stdout: "   12 Sun" }, { stdout: "", stderr: "ps: illegal option" }]) {
      const { exec } = fakeExec(Object.assign(new Error("exit 1"), { code: 1, ...extra }));
      await expect(macStartTimes([12], exec, {})).rejects.toMatchObject({ code: 1 });
    }
  });

  it("does not run ps without pids", async () => {
    const { exec, calls } = fakeExec("");
    expect(await macStartTimes([], exec, {})).toEqual(new Map());
    expect(calls).toEqual([]);
  });
});

describe("execWithEnv (the default exec of macStartTimes)", () => {
  it("runs the file with the env, utf8 and a 15 s timeout and resolves stdout", async () => {
    const seen: unknown[] = [];
    const run: ExecFileUtf8 = (file, args, options, callback) => {
      seen.push({ file, args, options });
      callback(null, "out", "");
    };
    expect(await execWithEnv(run)("/bin/ps", ["-p", "1"], { TZ: "UTC" })).toBe("out");
    expect(seen).toEqual([
      {
        file: "/bin/ps",
        args: ["-p", "1"],
        options: { encoding: "utf8", env: { TZ: "UTC" }, timeout: 15_000 },
      },
    ]);
  });

  it("rejects with stdout and stderr attached, so an empty ps exit 1 counts as no pids", async () => {
    const run: ExecFileUtf8 = (_f, _a, _o, callback) =>
      callback(Object.assign(new Error("Command failed"), { code: 1 }), "", "");
    const exec = execWithEnv(run);
    await expect(exec("/bin/ps", [], {})).rejects.toMatchObject({
      code: 1,
      stdout: "",
      stderr: "",
    });
    expect(await macStartTimes([99998], exec, {})).toEqual(new Map());
  });
});
