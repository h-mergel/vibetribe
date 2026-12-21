import { describe, expect, it } from "vitest";
import { INSPECTOR_MESSAGE_FAILED, routeInspector } from "../src/inspector-router";

const TOKEN = "glpat-fake-test-value";

function run(msg: unknown, boom = false) {
  const calls: unknown[] = [];
  const lines: string[] = [];
  const fail = () => {
    throw new Error(`boom ${TOKEN}`);
  };
  routeInspector(
    msg,
    {
      gitlab: boom ? fail : (r) => calls.push(r),
      refresh: boom ? fail : () => calls.push("refresh"),
    },
    (l) => lines.push(l),
  );
  return { calls, lines };
}

describe("routeInspector", () => {
  it("passes exact requests and sends refresh to refresh()", () => {
    expect(run({ gitlab: { type: "refresh" } }).calls).toEqual(["refresh"]);
    expect(run({ gitlab: { type: "token", token: "x" } }).calls).toEqual([
      { type: "token", token: "x" },
    ]);
    expect(run({ gitlab: { type: "remove-token" } }).calls).toEqual([{ type: "remove-token" }]);
    expect(run({ gitlab: { type: "add-project", path: "h2k/app", extra: 1 } }).calls).toEqual([
      { type: "add-project", path: "h2k/app" },
    ]);
    expect(run({ gitlab: { type: "remove-project", id: 42 } }).calls).toEqual([
      { type: "remove-project", id: 42 },
    ]);
  });

  it("drops everything else silently", () => {
    for (const junk of [
      null,
      "x",
      5,
      [],
      {},
      { setup: "install" },
      { gitlab: "refresh" },
      { gitlab: { type: "drop-tables" } },
      { gitlab: { type: "token", token: 5 } },
      { gitlab: { type: "add-project" } },
      { gitlab: { type: "remove-project", id: "42" } },
      { gitlab: { type: "remove-project", id: 1.5 } },
      { gitlab: { type: "remove-project", id: Number.NaN } },
      { gitlab: { type: "remove-project", id: Number.MAX_SAFE_INTEGER + 1 } },
    ]) {
      expect(run(junk)).toEqual({ calls: [], lines: [] });
    }
  });

  it("a throwing handler logs one fixed line without the payload", () => {
    const { lines } = run({ gitlab: { type: "token", token: TOKEN } }, true);
    expect(lines).toEqual([INSPECTOR_MESSAGE_FAILED]);
    expect(run({ gitlab: { type: "refresh" } }, true).lines).toEqual([INSPECTOR_MESSAGE_FAILED]);
  });
});
