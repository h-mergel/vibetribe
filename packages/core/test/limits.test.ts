import { describe, expect, it } from "vitest";
import {
  LimitsStore,
  LOGIN_WARN_MS,
  levelOf,
  loginLeft,
  WINDOW_MS,
  type WindowInput,
} from "../src/limits";

const H = 3_600_000;

describe("loginLeft", () => {
  it("counts down only the last three days before the login runs out", () => {
    expect(LOGIN_WARN_MS).toBe(72 * H);
    expect(loginLeft(100 * H, 100 * H - 72 * H)).toBe(72 * H);
    expect(loginLeft(100 * H, 100 * H - 72 * H - 1)).toBeNull();
    expect(loginLeft(100 * H, 99 * H)).toBe(H);
  });

  it("says nothing without an expiry or once it has passed (the deck then asks to sign in)", () => {
    expect(loginLeft(null, 0)).toBeNull();
    expect(loginLeft(5 * H, 5 * H)).toBeNull();
    expect(loginLeft(5 * H, 6 * H)).toBeNull();
  });
});

describe("LimitsStore login expiry", () => {
  it("keeps the last expiry it was told, null at first", () => {
    const s = new LimitsStore();
    expect(s.loginExpiresAt).toBeNull();
    s.setLoginExpiresAt(9 * H);
    expect(s.loginExpiresAt).toBe(9 * H);
    s.setLoginExpiresAt(null);
    expect(s.loginExpiresAt).toBeNull();
  });
});

describe("levelOf", () => {
  it("neutral < 60, amber < 85, red >= 85", () => {
    expect(levelOf(59.9)).toBe("neutral");
    expect(levelOf(60)).toBe("amber");
    expect(levelOf(84.9)).toBe("amber");
    expect(levelOf(85)).toBe("red");
  });
});

describe("LimitsStore windows", () => {
  it("computes pace and ahead-of-plan from resetsAt", () => {
    const s = new LimitsStore();
    // window started 1h ago (resets in 4h) -> pace 20 %
    s.ingestEndpoint({ fiveHour: { usedPct: 35, resetsAt: 4 * H } }, 0);
    const w = s.window("five_hour", 0);
    expect(w?.pacePct).toBeCloseTo(20);
    expect(w?.aheadOfPlan).toBe(true);
    expect(w?.level).toBe("neutral");
    expect(w?.stale).toBe(false);
  });

  it("newest reading wins across sources", () => {
    const s = new LimitsStore();
    s.ingestStatusline({ fiveHour: { usedPct: 50, resetsAt: 4 * H } }, 2_000, "s");
    s.ingestEndpoint({ fiveHour: { usedPct: 40, resetsAt: 4 * H } }, 1_000);
    expect(s.window("five_hour", 2_000)?.usedPct).toBe(50);
  });

  it("rolls over to 0 % once resetsAt has passed", () => {
    const s = new LimitsStore();
    s.ingestEndpoint({ sevenDay: { usedPct: 95, resetsAt: 10_000 } }, 0);
    expect(s.window("seven_day", 10_000)).toMatchObject({
      usedPct: 0,
      resetsAt: null,
      pacePct: null,
      rolledOver: true,
    });
  });

  it("a statusline snapshot without the window after reset means a new window", () => {
    const s = new LimitsStore();
    s.ingestStatusline({ fiveHour: { usedPct: 80, resetsAt: 5_000 } }, 0, "s");
    s.ingestStatusline({}, 6_000, "s");
    expect(s.window("five_hour", 6_000)).toMatchObject({
      usedPct: 0,
      resetsAt: null,
      rolledOver: true,
    });
  });

  it("marks windows stale after 15 minutes", () => {
    const s = new LimitsStore();
    s.ingestEndpoint({ fiveHour: { usedPct: 10, resetsAt: 4 * H } }, 0);
    expect(s.window("five_hour", 15 * 60_000)?.stale).toBe(false);
    expect(s.window("five_hour", 15 * 60_000 + 1)?.stale).toBe(true);
  });

  it("clamps implausible percentages to 0..100", () => {
    const s = new LimitsStore();
    s.ingestEndpoint(
      {
        fiveHour: { usedPct: 140, resetsAt: 4 * H },
        sevenDay: { usedPct: -3, resetsAt: WINDOW_MS.seven_day },
      },
      0,
    );
    expect(s.window("five_hour", 0)?.usedPct).toBe(100);
    expect(s.window("seven_day", 0)?.usedPct).toBe(0);
  });

  it("returns null without any reading", () => {
    expect(new LimitsStore().window("five_hour", 0)).toBeNull();
  });
});

describe("LimitsStore statusline readings of an idle session", () => {
  const STALE = 15 * 60_000;
  const stored = { usedPct: 40, resetsAt: 10 * H };
  const after = (input: WindowInput, at: number) => {
    const s = new LimitsStore();
    s.ingestEndpoint({ fiveHour: stored }, 0);
    s.ingestStatusline({ fiveHour: input }, at, "s");
    return s.window("five_hour", at);
  };

  it.each<[string, WindowInput]>([
    ["a lower value of the same window", { usedPct: 30, resetsAt: 10 * H }],
    ["a lower value whose reset differs by a rounding", { usedPct: 30, resetsAt: 10 * H + 900 }],
    ["an earlier window that still runs", { usedPct: 90, resetsAt: 5 * H }],
  ])("ignores %s and keeps the time of the stored one", (_name, input) => {
    expect(after(input, 1_000)).toMatchObject({ ...stored, receivedAt: 0 });
  });

  it.each<[string, WindowInput]>([
    ["the same value again", stored],
    ["a higher value of the same window", { usedPct: 41, resetsAt: 10 * H }],
    ["a higher value whose reset differs by a rounding", { usedPct: 41, resetsAt: 10 * H - 900 }],
    ["a lower value of a later window", { usedPct: 1, resetsAt: 15 * H }],
    ["a reading without a reset time", { usedPct: 30, resetsAt: null }],
  ])("takes %s", (_name, input) => {
    expect(after(input, 1_000)).toMatchObject({ ...input, receivedAt: 1_000 });
  });

  it("takes a lower value once the stored one is stale", () => {
    const low = { usedPct: 30, resetsAt: 10 * H };
    expect(after(low, STALE)?.usedPct).toBe(40);
    expect(after(low, STALE + 1)?.usedPct).toBe(30);
  });

  it("ignores an earlier window that still runs, even against a stale newer one", () => {
    expect(after({ usedPct: 90, resetsAt: 5 * H }, STALE + 1)).toMatchObject(stored);
  });

  it("ignores a window that is already over, even against a stale newer one", () => {
    expect(after({ usedPct: 90, resetsAt: 5 * H }, 6 * H)).toMatchObject({
      ...stored,
      rolledOver: false,
      stale: true,
    });
  });

  it("takes a new window after the stored one rolled over", () => {
    expect(after({ usedPct: 2, resetsAt: 15 * H }, 11 * H)).toMatchObject({ usedPct: 2 });
  });

  it("lets the endpoint correct downwards", () => {
    const s = new LimitsStore();
    s.ingestStatusline({ fiveHour: stored }, 0, "s");
    s.ingestEndpoint({ fiveHour: { usedPct: 5, resetsAt: 9 * H } }, 1_000);
    expect(s.window("five_hour", 1_000)).toMatchObject({ usedPct: 5, resetsAt: 9 * H });
  });
});

describe("LimitsStore repeats of one terminal session", () => {
  const STALE = 15 * 60_000;
  const week = (usedPct: number, resetsAt = 100 * H) => ({ sevenDay: { usedPct, resetsAt } });
  const shown = (s: LimitsStore, at: number) => {
    const w = s.window("seven_day", at);
    return [w?.usedPct, w?.receivedAt];
  };
  /** "idle" reported 80, then the endpoint corrected it to 2. */
  const corrected = () => {
    const s = new LimitsStore();
    s.ingestStatusline(week(80), 0, "idle");
    s.ingestEndpoint(week(2), 1_000);
    return s;
  };

  it("ignores the old value after the endpoint corrected it, and takes one from an active session", () => {
    const s = corrected();
    s.ingestStatusline(week(80), 2_000, "idle");
    expect(shown(s, 2_000)).toEqual([2, 1_000]);
    s.ingestStatusline(week(3), 3_000, "active");
    expect(shown(s, 3_000)).toEqual([3, 3_000]);
    s.ingestStatusline(week(80), 4_000, "idle");
    expect(shown(s, 4_000)).toEqual([3, 3_000]);
  });

  it("ignores the old value also once the stored one is stale", () => {
    const s = corrected();
    s.ingestStatusline(week(80), 1_001 + STALE, "idle");
    expect(shown(s, 1_001 + STALE)).toEqual([2, 1_000]);
  });

  it("takes a changed value of the same session", () => {
    const s = corrected();
    s.ingestStatusline(week(4), 2_000, "idle");
    expect(shown(s, 2_000)).toEqual([4, 2_000]);
  });

  it("a repeat of the stored value keeps it fresh, also when the endpoint's reset differs by a rounding", () => {
    const s = new LimitsStore();
    s.ingestStatusline(week(40), 0, "a");
    s.ingestStatusline(week(40), 1_000, "a");
    expect(shown(s, 1_000)).toEqual([40, 1_000]);
    s.ingestEndpoint(week(40, 100 * H + 123), 2_000);
    s.ingestStatusline(week(40), 3_000, "a");
    expect(shown(s, 3_000)).toEqual([40, 3_000]);
  });

  it("another session's first reading with the same value counts", () => {
    const s = corrected();
    s.ingestStatusline(week(80), 2_000, "other");
    expect(shown(s, 2_000)).toEqual([80, 2_000]);
  });

  it("forgets the sessions that are gone", () => {
    const s = corrected();
    s.keepStatuslines(new Set(["idle"]));
    s.ingestStatusline(week(80), 2_000, "idle");
    expect(shown(s, 2_000)).toEqual([2, 1_000]);
    s.keepStatuslines(new Set());
    s.ingestStatusline(week(80), 3_000, "idle");
    expect(shown(s, 3_000)).toEqual([80, 3_000]);
  });
});

describe("LimitsStore windows the endpoint reports as absent", () => {
  const STALE = 15 * 60_000;
  const reading = { usedPct: 40, resetsAt: 4 * H };

  it("knows nothing about a window before any report", () => {
    expect(new LimitsStore().noWindow(0)).toEqual([]);
  });

  it("marks a window reported as null, per window", () => {
    const s = new LimitsStore();
    s.ingestEndpoint({ fiveHour: null, sevenDay: reading }, 0);
    expect(s.noWindow(0)).toEqual(["five_hour"]);
    expect(s.window("five_hour", 0)).toBeNull();
    expect(s.window("seven_day", 0)?.usedPct).toBe(40);
  });

  it("does not mark a window the reply says nothing about", () => {
    const s = new LimitsStore();
    s.ingestEndpoint({}, 0);
    expect(s.noWindow(0)).toEqual([]);
  });

  it("keeps a reading that is not stale yet, so one null does not blank the tile", () => {
    const s = new LimitsStore();
    s.ingestStatusline({ fiveHour: reading }, 0, "s");
    s.ingestEndpoint({ fiveHour: null }, STALE);
    expect(s.noWindow(STALE)).toEqual([]);
    expect(s.window("five_hour", STALE)?.usedPct).toBe(40);
  });

  it("drops a stale reading", () => {
    const s = new LimitsStore();
    s.ingestEndpoint({ fiveHour: reading }, 0);
    s.ingestEndpoint({ fiveHour: null }, STALE + 1);
    expect(s.noWindow(STALE + 1)).toEqual(["five_hour"]);
    expect(s.window("five_hour", STALE + 1)).toBeNull();
  });

  it("does not let an old cached null displace a newer reading", () => {
    const s = new LimitsStore();
    s.ingestStatusline({ fiveHour: { usedPct: 40, resetsAt: 12 * H } }, 10 * H, "s");
    s.ingestEndpoint({ fiveHour: null }, 0);
    expect(s.noWindow(10 * H)).toEqual([]);
    expect(s.window("five_hour", 10 * H)?.usedPct).toBe(40);
  });

  it.each([
    ["endpoint", (s: LimitsStore) => s.ingestEndpoint({ fiveHour: reading }, 1)],
    ["statusline", (s: LimitsStore) => s.ingestStatusline({ fiveHour: reading }, 1, "s")],
  ])("clears the mark with the next %s reading", (_source, ingest) => {
    const s = new LimitsStore();
    s.ingestEndpoint({ fiveHour: null }, 0);
    ingest(s);
    expect(s.noWindow(1)).toEqual([]);
    expect(s.window("five_hour", 1)?.usedPct).toBe(40);
  });

  it("stops claiming no window once the report is stale", () => {
    const s = new LimitsStore();
    s.ingestEndpoint({ fiveHour: null }, 0);
    expect(s.noWindow(STALE)).toEqual(["five_hour"]);
    expect(s.noWindow(STALE + 1)).toEqual([]);
  });

  it("a later reply that says nothing about the window clears the mark", () => {
    const s = new LimitsStore();
    s.ingestEndpoint({ fiveHour: null }, 0);
    s.ingestEndpoint({ sevenDay: reading }, 1);
    expect(s.noWindow(1)).toEqual([]);
  });
});

describe("LimitsStore extra usage and auth", () => {
  it("keeps extra usage and marks it stale after 10 minutes", () => {
    const s = new LimitsStore();
    s.ingestEndpoint(
      { extra: { enabled: true, usedCredits: 12.4, monthlyLimit: 50, currency: "EUR" } },
      0,
    );
    expect(s.extra(600_000)).toMatchObject({
      usedCredits: 12.4,
      monthlyLimit: 50,
      currency: "EUR",
      stale: false,
    });
    expect(s.extra(600_001)?.stale).toBe(true);
  });

  it("carries the inactive reason into the view", () => {
    const s = new LimitsStore();
    s.ingestEndpoint(
      {
        extra: {
          enabled: false,
          usedCredits: 0,
          monthlyLimit: 50,
          currency: "EUR",
          inactive: "no_credit",
        },
      },
      0,
    );
    expect(s.extra(1)?.inactive).toBe("no_credit");
  });

  it("auth expires on demand and recovers with the next endpoint reading", () => {
    const s = new LimitsStore();
    s.setAuthExpired();
    expect(s.auth).toBe("expired");
    s.ingestEndpoint({}, 1);
    expect(s.auth).toBe("ok");
  });
});
