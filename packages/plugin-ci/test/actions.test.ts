import type {
  KeyDownEvent,
  KeyUpEvent,
  WillAppearEvent,
  WillDisappearEvent,
} from "@elgato/streamdeck";
import type { PressKind } from "@vibetribe/deck";
import { describe, expect, it } from "vitest";
import { CiAction, registerActions } from "../src/actions";
import type { CiController } from "../src/compose";
import type { CiKeyPlacement } from "../src/deck/keys";
import { ACTION_UUIDS } from "../src/ids";

class FakeController implements CiController {
  readonly appeared: CiKeyPlacement[] = [];
  readonly gone: string[] = [];
  readonly presses: [string, PressKind][] = [];
  keyAppeared(p: CiKeyPlacement): void {
    this.appeared.push(p);
  }
  keyDisappeared(id: string): void {
    this.gone.push(id);
  }
  press(id: string, kind: PressKind): void {
    this.presses.push([id, kind]);
  }
}

interface Opts {
  id?: string;
  coordinates?: { row: number; column: number };
  multi?: boolean;
  isKey?: boolean;
  deviceType?: number;
  settings?: Record<string, unknown>;
}
const ev = <T>(o: Opts = {}): T =>
  ({
    action: {
      id: o.id ?? "k1",
      device: { id: "dev1", type: o.deviceType },
      coordinates: o.coordinates,
      isKey: () => o.isKey ?? true,
      isInMultiAction: () => o.multi ?? false,
    },
    payload: { settings: o.settings ?? {} },
  }) as unknown as T;

describe("CiAction", () => {
  it("routes on the manifest id of its role", () => {
    const c = new FakeController();
    expect(new CiAction("pipelines", c).manifestId).toBe(ACTION_UUIDS.pipelines);
    expect(new CiAction("pipeline", c).manifestId).toBe(ACTION_UUIDS.pipeline);
  });

  it("the live key reports its device type and whether it leads back; pipeline keys never lead back", () => {
    const c = new FakeController();
    const coordinates = { row: 0, column: 1 };
    new CiAction("pipelines", c).onWillAppear(
      ev<WillAppearEvent>({ coordinates, deviceType: 0, settings: { back: true } }),
    );
    new CiAction("pipeline", c).onWillAppear(
      ev<WillAppearEvent>({ id: "k2", coordinates, deviceType: 0, settings: { back: true } }),
    );
    expect(c.appeared).toEqual([
      {
        id: "k1",
        role: "pipelines",
        back: true,
        device: "dev1",
        deviceType: 0,
        row: 0,
        column: 1,
      },
      { id: "k2", role: "pipeline", back: false, device: "dev1", row: 0, column: 1 },
    ]);
  });

  it("skips multi-action children, keys without coordinates and non-keys", () => {
    const c = new FakeController();
    const a = new CiAction("pipeline", c);
    a.onWillAppear(ev<WillAppearEvent>({ coordinates: { row: 0, column: 0 }, multi: true }));
    a.onWillAppear(ev<WillAppearEvent>({}));
    a.onWillAppear(ev<WillAppearEvent>({ coordinates: { row: 0, column: 0 }, isKey: false }));
    expect(c.appeared).toEqual([]);
  });

  it("turns key down/up into short and long presses and drops a press whose key vanished", () => {
    const c = new FakeController();
    let t = 0;
    const a = new CiAction("pipeline", c, () => t);
    t = 1_000;
    a.onKeyDown(ev<KeyDownEvent>());
    t = 1_100;
    a.onKeyUp(ev<KeyUpEvent>());
    t = 2_000;
    a.onKeyDown(ev<KeyDownEvent>());
    t = 2_700;
    a.onKeyUp(ev<KeyUpEvent>());
    a.onKeyDown(ev<KeyDownEvent>());
    a.onWillDisappear(ev<WillDisappearEvent>());
    a.onKeyUp(ev<KeyUpEvent>());
    expect(c.presses).toEqual([
      ["k1", "short"],
      ["k1", "long"],
    ]);
    expect(c.gone).toEqual(["k1"]);
  });
});

describe("registerActions", () => {
  it("registers one action per role with the manifest ids", () => {
    const registered: CiAction[] = [];
    registerActions(new FakeController(), (a) => registered.push(a as CiAction));
    expect(registered.map((a) => a.manifestId)).toEqual(Object.values(ACTION_UUIDS));
  });
});
