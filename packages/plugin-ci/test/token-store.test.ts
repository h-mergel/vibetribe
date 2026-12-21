import { EventEmitter } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import {
  GitlabTokenStore,
  nodeTokenFs,
  POWERSHELL_EXE,
  type PowershellChild,
  powershellRunner,
  type RunPowerShell,
} from "../src/gitlab/token-store";

const PATH = "/fake/home/.vibetribe/gitlab-token";
const ORIGIN = "https://gitlab.h2k.test";
const TOKEN = "made-up-token-h2k-0123456789";

/**
 * A fake DPAPI: "protect" reverses and base64-encodes stdin, "unprotect" undoes it. Every call is
 * recorded, so a test can check what went into the script and what went over stdin.
 */
function fakeDpapi(fail: "never" | "protect" | "unprotect" | "empty" = "never") {
  const calls: { script: string; stdin: string }[] = [];
  const run: RunPowerShell = async (script, stdin) => {
    calls.push({ script, stdin });
    const protect = script.includes("::Protect(");
    if (fail === "empty") return { code: 0, stdout: "" };
    if ((fail === "protect" && protect) || (fail === "unprotect" && !protect)) {
      return { code: 1, stdout: "" };
    }
    if (protect)
      return { code: 0, stdout: Buffer.from([...stdin].reverse().join("")).toString("base64") };
    return {
      code: 0,
      stdout: [...Buffer.from(stdin.trim(), "base64").toString()].reverse().join(""),
    };
  };
  return { run, calls };
}

/** An in-memory file system that counts writes. */
function memFs() {
  const files = new Map<string, string>();
  let writes = 0;
  return {
    files,
    writes: () => writes,
    fs: {
      read: async (p: string) => files.get(p) ?? null,
      write: async (p: string, t: string) => {
        writes++;
        files.set(p, t);
      },
      remove: async (p: string) => {
        files.delete(p);
      },
    },
  };
}

function setup(fail: Parameters<typeof fakeDpapi>[0] = "never") {
  const dpapi = fakeDpapi(fail);
  const mem = memFs();
  const lines: string[] = [];
  const store = new GitlabTokenStore({
    path: PATH,
    run: dpapi.run,
    fs: mem.fs,
    log: (l) => lines.push(l),
  });
  return { store, dpapi, mem, lines };
}

describe("GitlabTokenStore", () => {
  it("saves the protected blob and loads it back for the same origin", async () => {
    const { store, mem } = setup();
    expect(await store.save(ORIGIN, TOKEN)).toBe("saved");
    const blob = mem.files.get(PATH);
    expect(blob).toBeDefined();
    expect(blob).not.toContain(TOKEN);
    expect(blob).toMatch(/^[A-Za-z0-9+/=]+$/);
    expect(await store.load(ORIGIN)).toBe(TOKEN);
    // the same origin written differently still matches
    expect(await store.load("https://GITLAB.h2k.test:443/")).toBe(TOKEN);
  });

  it("the token travels on stdin, never in the script or arguments", async () => {
    const { store, dpapi } = setup();
    await store.save(ORIGIN, TOKEN);
    await store.load(ORIGIN);
    expect(dpapi.calls).toHaveLength(2);
    for (const c of dpapi.calls) expect(c.script).not.toContain(TOKEN);
    expect(JSON.parse(dpapi.calls[0]?.stdin ?? "")).toEqual({ v: 1, origin: ORIGIN, token: TOKEN });
  });

  it("uses the exact DPAPI scripts", async () => {
    const { store, dpapi } = setup();
    await store.save(ORIGIN, TOKEN);
    await store.load(ORIGIN);
    expect(dpapi.calls.map((c) => c.script)).toEqual([
      "Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd(); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($t),$null,'CurrentUser'))",
      "Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd(); [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($t.Trim()),$null,'CurrentUser'))",
    ]);
  });

  it("a token for another origin is discarded", async () => {
    const { store, mem, lines } = setup();
    await store.save(ORIGIN, TOKEN);
    expect(await store.load("https://gitlab.com")).toBeNull();
    expect(mem.files.has(PATH)).toBe(false);
    expect(lines).toContain("gitlab token: other origin, discarded");
    expect(await store.load(ORIGIN)).toBeNull();
  });

  it("a failing PowerShell leaves no token file", async () => {
    for (const fail of ["protect", "empty"] as const) {
      const { store, mem, lines } = setup(fail);
      expect(await store.save(ORIGIN, TOKEN)).toBe("not_saved");
      expect(mem.writes()).toBe(0);
      expect(mem.files.has(PATH)).toBe(false);
      expect(lines).toContain("gitlab token: not saved");
    }
  });

  it("a runner that throws or a failing write is not_saved", async () => {
    const mem = memFs();
    const throwing = new GitlabTokenStore({
      path: PATH,
      run: async () => {
        throw new Error("spawn failed");
      },
      fs: mem.fs,
      log: () => {},
    });
    expect(await throwing.save(ORIGIN, TOKEN)).toBe("not_saved");
    const failingWrite = new GitlabTokenStore({
      path: PATH,
      run: fakeDpapi().run,
      fs: {
        ...mem.fs,
        write: async () => {
          throw new Error("disk full");
        },
      },
      log: () => {},
    });
    expect(await failingWrite.save(ORIGIN, TOKEN)).toBe("not_saved");
  });

  it("refuses an origin that is not https", async () => {
    const { store, dpapi, mem } = setup();
    expect(await store.save("http://gitlab.h2k.test", TOKEN)).toBe("not_saved");
    expect(await store.save("not a url", TOKEN)).toBe("not_saved");
    expect(dpapi.calls).toHaveLength(0);
    expect(mem.writes()).toBe(0);
  });

  it("load is null when the file is missing, without starting PowerShell", async () => {
    const { store, dpapi } = setup();
    expect(await store.load(ORIGIN)).toBeNull();
    expect(dpapi.calls).toHaveLength(0);
  });

  it("a file that cannot be read rejects without its path", async () => {
    const store = new GitlabTokenStore({
      path: PATH,
      run: async () => ({ code: 0, stdout: "" }),
      fs: {
        read: async () => Promise.reject(new Error(`EBUSY ${PATH}`)),
        write: async () => {},
        remove: async () => {},
      },
      log: () => {},
    });
    await expect(store.load(ORIGIN)).rejects.toThrow(/^token unreadable$/);
  });

  it("an undecryptable file rejects and is kept, a decrypted but malformed blob is null and removed", async () => {
    const failing = setup("unprotect");
    await failing.store.save(ORIGIN, TOKEN);
    await expect(failing.store.load(ORIGIN)).rejects.toThrow(/^token unreadable$/);
    expect(failing.mem.files.has(PATH)).toBe(true);

    for (const inner of [
      "not json",
      '{"v":2,"origin":"https://gitlab.h2k.test","token":"x"}',
      '{"v":1}',
    ]) {
      const { store, mem, lines } = setup();
      mem.files.set(PATH, Buffer.from([...inner].reverse().join("")).toString("base64"));
      expect(await store.load(ORIGIN)).toBeNull();
      expect(mem.files.has(PATH)).toBe(false);
      expect(lines).toContain("gitlab token: invalid, discarded");
    }
  });

  it("clear removes the file", async () => {
    const { store, mem } = setup();
    await store.save(ORIGIN, TOKEN);
    await store.clear();
    expect(mem.files.has(PATH)).toBe(false);
    expect(await store.load(ORIGIN)).toBeNull();
  });

  it("nothing the store logs contains the token", async () => {
    const all: string[] = [];
    for (const fail of ["never", "protect", "unprotect", "empty"] as const) {
      const { store, mem, lines } = setup(fail);
      await store.save(ORIGIN, TOKEN);
      await store.load(ORIGIN).catch(() => {});
      await store.load("https://other.h2k.test").catch(() => {});
      mem.files.set(PATH, Buffer.from(`}${TOKEN}`).toString("base64"));
      await store.load(ORIGIN).catch(() => {});
      await store.clear();
      all.push(...lines);
    }
    expect(all.length).toBeGreaterThan(0);
    for (const l of all) {
      expect(l).toMatch(/^gitlab token: [a-z ,]+$/);
      expect(l).not.toContain(TOKEN);
      expect(l).not.toContain("h2k");
    }
  });
});

/** A fake child process: records stdin, emits stdout and the exit code when told. */
function fakeChild() {
  const ee = new EventEmitter();
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  let written = "";
  stdin.on("data", (d: Buffer) => {
    written += d.toString("utf8");
  });
  let killed = false;
  const child: PowershellChild = Object.assign(ee, {
    stdin,
    stdout,
    kill: () => {
      killed = true;
      ee.emit("close", null);
      return true;
    },
  });
  return {
    child,
    emit: (event: string, ...args: unknown[]) => ee.emit(event, ...args),
    written: () => written,
    stdinEnded: () => stdin.writableEnded,
    killed: () => killed,
    finish(out: string, code: number) {
      stdout.end(out);
      setImmediate(() => ee.emit("close", code));
    },
  };
}

describe("powershellRunner", () => {
  it("spawns Windows PowerShell without a shell, script as argument, payload on stdin", async () => {
    const fc = fakeChild();
    const seen: { file: string; args: readonly string[]; options: Record<string, unknown> }[] = [];
    const run = powershellRunner({
      spawn: (file, args, options) => {
        seen.push({ file, args, options: options as Record<string, unknown> });
        return fc.child;
      },
    });
    const done = run("SCRIPT", "payload-h2k");
    fc.finish("  blob==\r\n", 0);
    expect(await done).toEqual({ code: 0, stdout: "blob==" });
    expect(POWERSHELL_EXE).toBe("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    expect(seen).toHaveLength(1);
    expect(seen[0]?.file).toBe(POWERSHELL_EXE);
    // no -ExecutionPolicy: an inline -Command is not subject to it, and no policy is overridden
    expect(seen[0]?.args).toEqual(["-NoProfile", "-NonInteractive", "-Command", "SCRIPT"]);
    expect(seen[0]?.options).toMatchObject({
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    expect(JSON.stringify(seen[0]?.args)).not.toContain("payload-h2k");
    expect(fc.written()).toBe("payload-h2k");
    expect(fc.stdinEnded()).toBe(true);
  });

  it("passes a non-zero exit through", async () => {
    const fc = fakeChild();
    const run = powershellRunner({ spawn: () => fc.child });
    const done = run("S", "x");
    fc.finish("", 1);
    expect(await done).toEqual({ code: 1, stdout: "" });
  });

  it("kills the process after the timeout and reports code null", async () => {
    const fc = fakeChild();
    const run = powershellRunner({ spawn: () => fc.child, timeoutMs: 5 });
    const r = await run("S", "x");
    expect(fc.killed()).toBe(true);
    expect(r.code).toBeNull();
  });

  it("a spawn that fails reports code null", async () => {
    const run = powershellRunner({
      spawn: () => {
        throw new Error("ENOENT");
      },
    });
    expect(await run("S", "x")).toEqual({ code: null, stdout: "" });
    const fc = fakeChild();
    const run2 = powershellRunner({ spawn: () => fc.child });
    const done = run2("S", "x");
    fc.emit("error", new Error("ENOENT"));
    expect(await done).toEqual({ code: null, stdout: "" });
  });
});

describe("nodeTokenFs", () => {
  it("writes atomically, reads a missing file as null and removes a missing file as done", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vt-token-"));
    try {
      const fs = nodeTokenFs();
      const path = join(dir, "sub", "gitlab-token");
      expect(await fs.read(path)).toBeNull();
      await fs.remove(path);
      await fs.write(path, "QUJD");
      expect(await fs.read(path)).toBe("QUJD");
      await fs.write(path, "REVG");
      expect(await fs.read(path)).toBe("REVG");
      expect(await readdir(join(dir, "sub"))).toEqual(["gitlab-token"]);
      await fs.remove(path);
      expect(await fs.read(path)).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
