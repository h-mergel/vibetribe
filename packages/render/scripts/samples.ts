import type { SessionState, SessionView } from "@vibetribe/core";
import { extraTile, homeTile, inboxTile, limitTile, slotTile } from "../src/fromCore";
import type { PipelineTile, PipelineTileState, StatusTile, Tile } from "../src/model";
import { REFERENCE_SAMPLES } from "./reference-samples";

const NOW = Date.UTC(2026, 9, 10, 12, 0);
const TZ = "Europe/Berlin";

export const sessionView: SessionView = {
  id: "g",
  key: { host: "wsl:Ubuntu", sessionId: "g" },
  hostKind: "wsl",
  agent: "claude",
  badge: "WSL",
  title: "Mobile Entwicklung Northwind",
  cwd: "/home/h2k/dev/projects/acme",
  state: "idle",
  detail: null,
  errorType: null,
  episodeSince: NOW - 65_000,
  episodeSeen: false,
  background: { count: 0, kinds: { shell: 0, agent: 0, monitor: 0, other: 0 }, stale: false },
  pid: 1,
  entrypoint: "claude-desktop",
  hostSessionId: null,
  bridgeSessionId: null,
};

const STATES: SessionState[] = [
  "needs_permission",
  "needs_input",
  "error",
  "done_unseen",
  "throttled",
  "working",
  "background",
  "idle",
  "no_signal",
];
const bg = { count: 3, kinds: { shell: 2, agent: 1, monitor: 0, other: 0 }, stale: false };
const still = { now: NOW, animated: false };
const calmDeck = { now: NOW, animated: new Set<string>() };
const base = sessionView;
const HOME_MIX: SessionView[] = (
  ["needs_permission", "error", "done_unseen", "working", "idle", "no_signal", "idle"] as const
).map((state, i) => ({ ...base, id: `g${i}`, state }));

const PIPELINE_STATES: PipelineTileState[] = ["failed", "manual", "running", "success", "canceled"];

const pipelineModel = (over: Partial<PipelineTile> = {}): PipelineTile => ({
  kind: "pipeline",
  project: "shop-api",
  label: "main",
  own: false,
  schedule: false,
  state: "running",
  fixRunning: false,
  since: "3 min",
  note: null,
  ...over,
});

const FIVE_ROWS: StatusTile["rows"] = [
  { source: "WIN", health: "ok" },
  { source: "WSL", health: "ok" },
  { source: "REM", health: "off" },
  { source: "LIM", health: "stale" },
  { source: "CI", health: "missing" },
];

/** The status rows of a Mac (no WSL row, GitLab off). */
const MAC_ROWS: StatusTile["rows"] = [
  { source: "MAC", health: "ok" },
  { source: "REM", health: "ok" },
  { source: "LIM", health: "stale" },
];

/**
 * GitLab tiles as the deck builds them (plugin `pipelinesTile`, `pipelineTile`): every state, a
 * running fix, the badges, the notes, overflow, and the status key with its fifth row.
 */
function pipelineSamples(): [string, Tile][] {
  return [
    ...PIPELINE_STATES.map((state): [string, Tile] => [
      `core-pipeline-${state}`,
      pipelineModel({ state, ...(state === "failed" ? { level: 1 } : {}) }),
    ]),
    ["core-pipeline-failed-seen", pipelineModel({ state: "failed", since: "1:05 h" })],
    ["core-pipeline-breath-low", pipelineModel({ state: "failed", level: 0.35, since: "42 s" })],
    [
      "core-pipeline-fix-running",
      pipelineModel({ state: "failed", fixRunning: true, level: 1, own: true, label: "!1234" }),
    ],
    [
      "core-pipeline-own-long",
      pipelineModel({
        project: "customer-portal-backend-service",
        label: "feature/very-long-branch-name-for-testing",
        own: true,
        state: "canceled",
        since: "12 h",
      }),
    ],
    ["core-pipeline-nightly", pipelineModel({ schedule: true, state: "success", label: "main" })],
    ["core-pipeline-not-found", pipelineModel({ state: "failed", note: "Not found" })],
    [
      "core-pipeline-as-of",
      pipelineModel({ state: "manual", schedule: true, note: "As of 14:32" }),
    ],
    ["core-pipeline-set-token", pipelineModel({ project: "", label: "", note: "Set token" })],
    ["core-pipeline-off", pipelineModel({ project: "", label: "", note: "GitLab off" })],
    ...PIPELINE_STATES.map((state): [string, Tile] => [
      `core-pipelines-${state}`,
      { kind: "pipelines", top: { state }, others: [], overflow: 0, health: "ok" },
    ]),
    ["core-pipelines-empty", { kind: "pipelines", top: null, others: [], overflow: 0 }],
    [
      "core-pipelines-full",
      {
        kind: "pipelines",
        top: { state: "failed", level: 0.675 },
        others: ["failed", "manual", "running", "success", "canceled"],
        overflow: 0,
        health: "ok",
      },
    ],
    [
      "core-pipelines-overflow",
      {
        kind: "pipelines",
        top: { state: "failed" },
        others: ["manual", "running", "running", "success", "canceled"],
        overflow: 120,
        health: "stale",
      },
    ],
    [
      "core-pipelines-set-token",
      {
        kind: "pipelines",
        top: null,
        others: [],
        overflow: 0,
        note: "Set token",
        health: "missing",
      },
    ],
    [
      "core-pipelines-off",
      { kind: "pipelines", top: null, others: [], overflow: 0, note: "GitLab off" },
    ],
    ["core-status-ci-down", { kind: "status", rows: FIVE_ROWS }],
    ["core-status-ci-expanded", { kind: "status", expanded: true, rows: FIVE_ROWS }],
    [
      "core-status-ci-expanded-alert",
      { kind: "status", expanded: true, alert: "Port in use", rows: FIVE_ROWS },
    ],
    [
      "core-status-ci-ok-alert",
      {
        kind: "status",
        alert: "Setup",
        rows: FIVE_ROWS.map((r) => ({ ...r, health: "ok" as const })),
      },
    ],
  ];
}

/** Tiles built from core views the way the deck builds them (English notes, seconds, flashes). */
export const CORE_SAMPLES: [string, Tile][] = [
  ...STATES.map((state): [string, Tile] => [
    `core-slot-${state}`,
    slotTile(
      {
        ...base,
        state,
        detail: state === "working" ? "Bash" : null,
        errorType:
          state === "error" ? "billing_error" : state === "throttled" ? "rate_limit" : null,
        background: state === "background" || state === "done_unseen" ? bg : base.background,
      },
      { ...still, tick: 1 },
    ),
  ]),
  ...STATES.map((state): [string, Tile] => [
    `core-opencode-${state}`,
    slotTile(
      {
        ...base,
        agent: "opencode",
        state,
        episodeSince: NOW - 59 * 60_000,
        background: state === "done_unseen" ? bg : base.background,
      },
      still,
    ),
  ]),
  [
    "core-opencode-no-link",
    slotTile(
      { ...base, agent: "opencode", state: "needs_input" },
      { ...still, flash: "no_target" },
    ),
  ],
  [
    "core-slot-breath-low",
    slotTile(
      { ...base, state: "needs_permission", episodeSince: NOW },
      { now: NOW, animated: true },
    ),
  ],
  ["core-slot-compacted", slotTile({ ...base, state: "idle", compacted: true }, still)],
  [
    "core-slot-compacted-press",
    slotTile({ ...base, state: "idle", compacted: true }, { ...still, flash: "no_target" }),
  ],
  ["core-slot-seen", slotTile({ ...base, state: "needs_permission", episodeSeen: true }, still)],
  [
    "core-slot-jumping",
    slotTile({ ...base, state: "done_unseen" }, { ...still, flash: "jumping" }),
  ],
  [
    "core-slot-no-link",
    slotTile({ ...base, state: "needs_input" }, { ...still, flash: "no_target" }),
  ],
  [
    "core-slot-remote",
    slotTile(
      {
        ...base,
        badge: "REM",
        hostKind: "remote",
        state: "needs_input",
        title: "Partner-Akquise Handoff fortführen",
        pid: null,
      },
      still,
    ),
  ],
  ["core-slot-japanese", slotTile({ ...base, title: "日本語のプロジェクト" }, still)],
  [
    "core-inbox",
    inboxTile(
      { top: { ...base, state: "needs_permission" }, waitingCount: 3, overflowCount: 2 },
      { now: NOW },
    ),
  ],
  [
    "core-inbox-cycling-no-link",
    inboxTile(
      { top: { ...base, state: "needs_input" }, waitingCount: 3, overflowCount: 0 },
      { now: NOW, flash: "no_target", cycle: { index: 2, total: 3 } },
    ),
  ],
  [
    "core-inbox-opening",
    inboxTile(
      { top: { ...base, state: "error" }, waitingCount: 1, overflowCount: 4 },
      { now: NOW, flash: "jumping" },
    ),
  ],
  ["core-inbox-empty", inboxTile({ top: null, waitingCount: 0, overflowCount: 0 }, { now: NOW })],
  [
    "core-limit-5h",
    limitTile(
      "5h",
      {
        id: "five_hour",
        usedPct: 62,
        resetsAt: NOW + 4_320_000,
        pacePct: 40,
        aheadOfPlan: true,
        level: "amber",
        stale: false,
        receivedAt: NOW,
        rolledOver: false,
      },
      "ok",
      NOW,
      TZ,
    ),
  ],
  [
    "core-limit-week-red",
    limitTile(
      "Week",
      {
        id: "seven_day",
        usedPct: 91,
        resetsAt: NOW + 2 * 86_400_000,
        pacePct: 70,
        aheadOfPlan: true,
        level: "red",
        stale: false,
        receivedAt: NOW,
        rolledOver: false,
      },
      "ok",
      NOW,
      TZ,
    ),
  ],
  ["core-limit-expired", limitTile("5h", null, "expired", NOW, TZ)],
  [
    "core-limit-login-days",
    limitTile(
      "5h",
      {
        id: "five_hour",
        usedPct: 41,
        resetsAt: NOW + 4_320_000,
        pacePct: 30,
        aheadOfPlan: false,
        level: "neutral",
        stale: false,
        receivedAt: NOW,
        rolledOver: false,
      },
      "ok",
      NOW,
      TZ,
      false,
      3 * 86_400_000,
    ),
  ],
  // the widest login note: "Login 59m"
  ["core-limit-login-minutes", limitTile("Week", null, "ok", NOW, TZ, false, 59 * 60_000)],
  ["core-limit-no-window", limitTile("Week", null, "ok", NOW, TZ, true)],
  [
    "core-extra",
    extraTile(
      {
        enabled: true,
        usedCredits: 12.4,
        monthlyLimit: 50,
        currency: "EUR",
        stale: false,
        receivedAt: NOW,
      },
      "ok",
      TZ,
    ),
  ],
  [
    "core-extra-disabled",
    extraTile(
      {
        enabled: false,
        usedCredits: 0,
        monthlyLimit: null,
        currency: "EUR",
        stale: false,
        receivedAt: NOW,
      },
      "ok",
      TZ,
    ),
  ],
  [
    "core-extra-no-credit",
    extraTile(
      {
        enabled: false,
        usedCredits: 0,
        monthlyLimit: 50,
        currency: "EUR",
        inactive: "no_credit",
        stale: false,
        receivedAt: NOW,
      },
      "ok",
      TZ,
    ),
  ],
  [
    "core-extra-limit-reached",
    extraTile(
      {
        enabled: false,
        usedCredits: 0,
        monthlyLimit: 50,
        currency: "EUR",
        inactive: "limit_reached",
        stale: false,
        receivedAt: NOW,
      },
      "ok",
      TZ,
    ),
  ],
  [
    "core-extra-inactive",
    extraTile(
      {
        enabled: false,
        usedCredits: 0,
        monthlyLimit: 50,
        currency: "EUR",
        inactive: "other",
        stale: false,
        receivedAt: NOW,
      },
      "ok",
      TZ,
    ),
  ],
  ["core-home-empty", homeTile([], calmDeck)],
  ...(["needs_permission", "needs_input", "error", "done_unseen"] as const).map(
    (state): [string, Tile] => [`core-home-${state}`, homeTile([{ ...base, state }], calmDeck)],
  ),
  ["core-home-working", homeTile([{ ...base, state: "working" }], calmDeck)],
  [
    "core-home-breath-low",
    homeTile([{ ...base, state: "needs_input", episodeSince: NOW }], {
      now: NOW,
      animated: new Set([base.id]),
    }),
  ],
  ["core-home-full", homeTile(HOME_MIX, calmDeck)],
  [
    "core-home-count-large",
    homeTile(
      Array.from({ length: 100 }, (_, i) => ({ ...base, id: `g${i}`, state: "error" as const })),
      calmDeck,
    ),
  ],
  ["core-home-stale", { ...homeTile(HOME_MIX, calmDeck), health: "stale" }],
  ["core-home-down", { ...homeTile(HOME_MIX, calmDeck), health: "missing" }],
  ["core-back", { kind: "back" }],
  ["core-credits", { kind: "credits" }],
  ...pipelineSamples(),
  [
    "core-status-expanded-alert",
    {
      kind: "status",
      expanded: true,
      alert: "No token",
      rows: [
        { source: "WIN", health: "missing" },
        { source: "WSL", health: "missing" },
        { source: "REM", health: "off" },
        { source: "LIM", health: "stale" },
      ],
    },
  ],
  ["core-status-mac", { kind: "status", rows: MAC_ROWS }],
  ["core-status-mac-expanded", { kind: "status", expanded: true, rows: MAC_ROWS }],
  [
    "core-status-mac-alert",
    { kind: "status", expanded: true, alert: "Port in use", rows: MAC_ROWS },
  ],
  [
    "core-slot-mac",
    slotTile(
      {
        ...base,
        key: { host: "mac", sessionId: "g" },
        hostKind: "mac",
        badge: "MAC",
        state: "needs_permission",
        detail: "Bash",
      },
      still,
    ),
  ],
];

/**
 * Every tile the gallery shows and `pnpm tiles:measure` checks: the 52 reference models of the
 * Claude Design handoff plus the tiles built from core views.
 */
export const GALLERY_SAMPLES: [string, Tile][] = [
  ...Object.entries(REFERENCE_SAMPLES),
  ...CORE_SAMPLES,
];
