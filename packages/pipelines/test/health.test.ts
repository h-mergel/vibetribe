import { describe, expect, it } from "vitest";
import {
  GITLAB_STALE_MS,
  GITLAB_TLS_ERROR,
  GITLAB_TOKEN_REJECTED,
  gitlabHealth,
  gitlabNeedsToken,
  type SourceRecord,
} from "../src/domain/health";

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const view = (tokenExpiresAt: number | null = null) => ({ tokenExpiresAt });
const rec = (over: Partial<SourceRecord> = {}): SourceRecord => ({
  lastAt: NOW,
  error: null,
  ...over,
});

describe("gitlabHealth", () => {
  it("health is null while GitLab is off", () => {
    expect(gitlabHealth(null, rec({ error: GITLAB_TOKEN_REJECTED }), NOW)).toBeNull();
    expect(gitlabHealth(null, undefined, NOW)).toBeNull();
  });

  it("a rejected token is missing", () => {
    expect(gitlabHealth(view(), rec({ error: GITLAB_TOKEN_REJECTED }), NOW)).toBe("missing");
    // with data from before, a TLS error is down too, not only stale
    expect(gitlabHealth(view(), rec({ error: GITLAB_TLS_ERROR }), NOW)).toBe("missing");
  });

  it("no good pass for GITLAB_STALE_MS is stale", () => {
    expect(gitlabHealth(view(), rec({ lastAt: NOW - GITLAB_STALE_MS }), NOW)).toBe("ok");
    expect(gitlabHealth(view(), rec({ lastAt: NOW - GITLAB_STALE_MS - 1 }), NOW)).toBe("stale");
    // a failed pass alone is not enough while the data is fresh
    expect(gitlabHealth(view(), rec({ error: "network error" }), NOW)).toBe("ok");
    // never a good pass: stale once a call failed, ok before the first pass
    expect(gitlabHealth(view(), rec({ lastAt: null, error: "network error" }), NOW)).toBe("stale");
    expect(gitlabHealth(view(), rec({ lastAt: null }), NOW)).toBe("ok");
    expect(gitlabHealth(view(), undefined, NOW)).toBe("ok");
  });

  it("a token that runs out within 7 days is stale", () => {
    expect(gitlabHealth(view(NOW + 6 * DAY), rec(), NOW)).toBe("stale");
    expect(gitlabHealth(view(NOW + 8 * DAY), rec(), NOW)).toBe("ok");
    expect(gitlabHealth(view(NOW + 7 * DAY), rec(), NOW)).toBe("ok");
    expect(gitlabHealth(view(NOW + 7 * DAY - 1), rec(), NOW)).toBe("stale");
  });
});

describe("gitlabNeedsToken", () => {
  it("asks for a token only while GitLab is on and GitLab rejected the token", () => {
    expect(gitlabNeedsToken(view(), rec({ error: GITLAB_TOKEN_REJECTED }))).toBe(true);
    expect(gitlabNeedsToken(view(), rec({ error: GITLAB_TLS_ERROR }))).toBe(false);
    expect(gitlabNeedsToken(view(), rec())).toBe(false);
    expect(gitlabNeedsToken(view(), undefined)).toBe(false);
    expect(gitlabNeedsToken(null, rec({ error: GITLAB_TOKEN_REJECTED }))).toBe(false);
  });
});
