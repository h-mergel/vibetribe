import { describe, expect, it, vi } from "vitest";
import {
  followOpencodeWeb,
  isWebJump,
  OPENCODE_WEB_REFUSED,
  opencodeWebOf,
  opencodeWebUrl,
  openOpencodeWebPage,
  webOriginOf,
} from "../src/opencode-web";

describe("webOriginOf", () => {
  it("accepts http and https origins", () => {
    expect(webOriginOf("http://localhost:4096")).toBe("http://localhost:4096");
    expect(webOriginOf("https://oc.example:8443")).toBe("https://oc.example:8443");
  });
  it("accepts a trailing slash", () => {
    expect(webOriginOf("http://localhost:4096/")).toBe("http://localhost:4096");
  });
  it.each([
    "",
    "localhost:4096",
    "ftp://h",
    "http://u:p@h:1",
    "http://h/x",
    "http://h/?a",
    "http://h/#a",
    "http://h?",
    "https://h/x",
    "javascript:alert(1)",
    "http://h\\x",
    4096,
    null,
  ])("refuses %j", (v) => {
    expect(webOriginOf(v)).toBeNull();
  });
});

it("opencodeWebOf reads the global setting and treats junk as unset", () => {
  expect(opencodeWebOf({ opencodeWeb: "http://localhost:4096" })).toBe("http://localhost:4096");
  expect(opencodeWebOf({ opencodeWeb: "nope" })).toBeNull();
  expect(opencodeWebOf({})).toBeNull();
  expect(opencodeWebOf(null)).toBeNull();
});

it("opencodeWebUrl uses the web client's own path form", () => {
  expect(opencodeWebUrl("http://localhost:4096", "ses_abc")).toBe(
    "http://localhost:4096/server/aHR0cDovL2xvY2FsaG9zdDo0MDk2/session/ses_abc",
  );
});

it("the server part encodes the normalized origin", () => {
  const origin = webOriginOf("HTTP://LocalHost:80") as string;
  expect(origin).toBe("http://localhost");
  expect(opencodeWebUrl(origin, "ses_a")).toBe(
    `http://localhost/server/${Buffer.from("http://localhost").toString("base64url")}/session/ses_a`,
  );
});

it("isWebJump tells web links from deep links", () => {
  expect(isWebJump("http://h/x")).toBe(true);
  expect(isWebJump("https://h/x")).toBe(true);
  expect(isWebJump("opencode://session/ses_a")).toBe(false);
  expect(isWebJump("claude://claude.ai/code/session_a")).toBe(false);
});

describe("openOpencodeWebPage", () => {
  const ORIGIN = "http://localhost:4096";
  const B64 = "aHR0cDovL2xvY2FsaG9zdDo0MDk2";
  const GOOD = opencodeWebUrl(ORIGIN, "ses_abc");
  const run = (url: string, origin = ORIGIN) => {
    const opened: string[] = [];
    const lines: string[] = [];
    const ok = openOpencodeWebPage({ openUrl: (u) => opened.push(u) }, url, origin, (l) =>
      lines.push(l),
    );
    return { ok, opened, lines };
  };

  it("opens exactly the session link", () => {
    const r = run(GOOD);
    expect(r.ok).toBe(true);
    expect(r.opened).toEqual([GOOD]);
    expect(r.lines).toEqual([]);
  });

  it.each([
    ["another origin", opencodeWebUrl("http://localhost:4097", "ses_abc")],
    [
      "a wrong server part",
      `${ORIGIN}/server/${Buffer.from("http://other:1").toString("base64url")}/session/ses_abc`,
    ],
    ["an extra path segment", `${GOOD}/more`],
    ["a query", `${GOOD}?x=1`],
    ["a fragment", `${GOOD}#a`],
    ["credentials", GOOD.replace("http://", "http://u:p@")],
    ["a deep link", "opencode://session/ses_abc"],
    ["unparsable text", "not a url"],
    ["a backslash authority trick", `http://localhost:4096\\@evil/server/${B64}/session/ses_abc`],
    ["another scheme on the same host", GOOD.replace("http:", "https:")],
    ["an uppercase path", `${ORIGIN}/SERVER/${B64}/session/ses_abc`],
    ["a percent-encoded path", `${ORIGIN}/server/${B64}/%73ession/ses_abc`],
    ["a javascript link", "javascript:alert(1)"],
    ["a bad session id", `${ORIGIN}/server/aHR0cDovL2xvY2FsaG9zdDo0MDk2/session/abc`],
  ])("refuses %s", (_name, url) => {
    const r = run(url);
    expect(r.ok).toBe(false);
    expect(r.opened).toEqual([]);
    expect(r.lines).toEqual([OPENCODE_WEB_REFUSED]);
  });

  it("refuses an empty configured origin", () => {
    const r = run(GOOD, "");
    expect(r.ok).toBe(false);
    expect(r.opened).toEqual([]);
    expect(r.lines).toEqual([OPENCODE_WEB_REFUSED]);
  });
});

describe("followOpencodeWeb", () => {
  it("applies the saved setting, then every change", async () => {
    const listeners: ((ev: { settings: unknown }) => void)[] = [];
    const applied: (string | null)[] = [];
    followOpencodeWeb(
      {
        getGlobalSettings: async () => ({ opencodeWeb: "http://localhost:4096" }),
        onDidReceiveGlobalSettings: (l) => listeners.push(l),
      },
      (o) => applied.push(o),
      () => {},
    );
    await vi.waitFor(() => expect(applied).toEqual(["http://localhost:4096"]));
    listeners[0]?.({ settings: { opencodeWeb: "" } });
    expect(applied).toEqual(["http://localhost:4096", null]);
  });

  it("logs a failed read and applies null", async () => {
    const applied: (string | null)[] = [];
    const lines: string[] = [];
    followOpencodeWeb(
      {
        getGlobalSettings: async () => {
          throw new Error("not connected");
        },
        onDidReceiveGlobalSettings: () => {},
      },
      (o) => applied.push(o),
      (l) => lines.push(l),
    );
    await vi.waitFor(() =>
      expect(lines).toEqual(["global settings not read: Error: not connected"]),
    );
    expect(applied).toEqual([null]);
  });
});
