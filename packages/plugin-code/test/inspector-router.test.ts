import { describe, expect, it } from "vitest";
import {
  INSPECTOR_MESSAGE_FAILED,
  onInspectorMessage,
  routeInspectorMessage,
} from "../src/inspector-router";

const SECRET = "glpat-fake-test-value";

describe("routeInspectorMessage", () => {
  it("routes setup messages and drops the rest, GitLab messages of an old page included", () => {
    const setup: unknown[] = [];
    routeInspectorMessage({ setup: "install" }, (p) => setup.push(p));
    for (const junk of [
      null,
      "setup",
      [],
      {},
      { other: 1 },
      { gitlab: { type: "refresh" } },
      { gitlab: { type: "token", token: SECRET } },
    ]) {
      routeInspectorMessage(junk, (p) => setup.push(p));
    }
    expect(setup).toEqual([{ setup: "install" }]);
  });
});

describe("onInspectorMessage", () => {
  it("a handler that throws synchronously never reaches the SDK and logs nothing from the payload", () => {
    const lines: string[] = [];
    const boom = () => {
      throw new Error(`boom ${SECRET}`);
    };
    expect(() =>
      onInspectorMessage({ payload: { setup: SECRET } }, boom, (l) => lines.push(l)),
    ).not.toThrow();
    // reading the event itself is inside the guard too
    const bad = {
      get payload(): unknown {
        throw new Error(SECRET);
      },
    };
    expect(() => onInspectorMessage(bad, boom, (l) => lines.push(l))).not.toThrow();
    expect(INSPECTOR_MESSAGE_FAILED).toBe("inspector message failed");
    expect(lines).toEqual(Array(2).fill("inspector message failed"));
  });

  it("routes like routeInspectorMessage and logs nothing when all is well", () => {
    const lines: string[] = [];
    const setup: unknown[] = [];
    onInspectorMessage(
      { payload: { setup: "remove" } },
      (p) => setup.push(p),
      (l) => lines.push(l),
    );
    expect(setup).toEqual([{ setup: "remove" }]);
    expect(lines).toEqual([]);
  });
});
