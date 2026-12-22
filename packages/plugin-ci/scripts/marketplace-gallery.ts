import { type PipelineFamilyTile, renderPipeline } from "@vibetribe/render/pipelines";
import { svgToPng } from "@vibetribe/render/png";

const WIDTH = 1920;
const HEIGHT = 960;
const BACKGROUND = "#0E1116";
/** Darker than a tile, so tiles without a frame keep their outline. */
const STATES_GROUND = "#06080A";
const PANEL = "#1C1F24";
const LINE = "#2E333A";
const CONTROL = "#2A2E35";
const CONTROL_LINE = "#4A5059";
const MUTED = "#9AA3AD";
const TEXT = "#E6E9ED";
const GREEN = "#2BD4A0";
const TILE = 200;

type Captioned = readonly [tile: PipelineFamilyTile, title: string, ...lines: string[]];

const pipe = (
  state: "failed" | "manual" | "running" | "success" | "canceled",
  since: string,
  more: Partial<Extract<PipelineFamilyTile, { kind: "pipeline" }>> = {},
): PipelineFamilyTile => ({
  kind: "pipeline",
  project: "shop-api",
  label: "main",
  own: false,
  schedule: false,
  fixRunning: false,
  state,
  since,
  ...more,
});

/** One tile per state a pipeline key can show. */
export const STATE_TILES: readonly Captioned[] = [
  [pipe("failed", "4 min", { level: 1 }), "Failed", "breathes until", "you have seen it"],
  [
    pipe("failed", "18 min", { project: "web-app" }),
    "Failed, seen",
    "red until a newer",
    "one is green",
  ],
  [
    pipe("failed", "35 min", { label: "fix/auth", own: true, fixRunning: true }),
    "Retrying",
    "a newer pipeline",
    "is running",
  ],
  [pipe("manual", "1:05 h", { project: "web-app" }), "Manual", "waits for a", "manual step"],
  [pipe("running", "2 min", { project: "docs" }), "Running", "shows how long"],
  [pipe("success", "25 min"), "Passed", "calm, no frame"],
  [
    pipe("canceled", "12 min", { project: "docs", label: "fix/typo", own: true }),
    "Canceled",
    "calm, in grey",
  ],
];

const OTHER_TILES: readonly Captioned[] = [
  [
    {
      kind: "pipelines",
      top: { state: "failed" },
      others: ["failed", "manual", "running", "success", "canceled"],
      overflow: 0,
      health: "ok",
    },
    "Live key",
    "on your main screen",
  ],
  [
    pipe("running", "42 s", { project: "web-app", label: "!45", own: true }),
    "Merge request",
    "your own: “you”",
  ],
  [pipe("success", "6 h", { schedule: true }), "Schedule", "marked with a clock"],
  [{ kind: "back" }, "Back", "to your own profile"],
];

const text = (x: number, y: number, size: number, fill: string, body: string, more = ""): string =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}"${more}>${body}</text>`;
const BOLD = ' font-weight="bold"';

const canvas = (body: string, ground = BACKGROUND): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" font-family="DejaVu Sans">` +
  `<rect width="${WIDTH}" height="${HEIGHT}" fill="${ground}"/>${body}</svg>`;

/** As a picture, because the tiles' own ids would clash inside one SVG. */
function tileImage(tile: PipelineFamilyTile, x: number, y: number, size: number): string {
  const png = svgToPng(renderPipeline(tile), size * 2);
  const clip = `tile-${x}-${y}`;
  return (
    `<clipPath id="${clip}"><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size * 0.14}"/></clipPath>` +
    `<image href="data:image/png;base64,${png.toString("base64")}" x="${x}" y="${y}" width="${size}" height="${size}" clip-path="url(#${clip})"/>`
  );
}

const row = (tiles: readonly Captioned[], y: number): string =>
  tiles
    .map(([tile, title, ...lines], i) => {
      const x = 96 + i * 254;
      return (
        tileImage(tile, x, y, TILE) +
        text(x, y + TILE + 38, 23, TEXT, title, BOLD) +
        lines.map((line, n) => text(x, y + TILE + 68 + n * 27, 20, MUTED, line)).join("")
      );
    })
    .join("");

/** Every pipeline state on a key, and below it the other keys of the plugin. */
export function statesGallerySvg(): string {
  return canvas(
    text(96, 104, 52, "#FFFFFF", "Readable at a glance", BOLD) +
      text(
        96,
        150,
        25,
        MUTED,
        "Every state has a color, a shape and a word. Only a new failure breathes.",
      ) +
      row(STATE_TILES, 202) +
      row(OTHER_TILES, 590),
    STATES_GROUND,
  );
}

const step = (x: number, n: number, title: string, sub: string): string =>
  `<circle cx="${x + 22}" cy="300" r="22" fill="none" stroke="${GREEN}" stroke-width="3"/>` +
  text(x + 22, 309, 24, GREEN, String(n), `${BOLD} text-anchor="middle"`) +
  text(x + 62, 296, 26, TEXT, title, BOLD) +
  text(x + 62, 330, 21, MUTED, sub);

const button = (x: number, y: number, w: number, label: string): string =>
  `<rect x="${x}" y="${y}" width="${w}" height="44" rx="6" fill="${CONTROL}" stroke="${CONTROL_LINE}"/>` +
  text(x + w / 2, y + 29, 20, TEXT, label, ' text-anchor="middle"');

const field = (x: number, y: number, w: number, value: string): string =>
  `<rect x="${x}" y="${y}" width="${w}" height="44" rx="6" fill="${BACKGROUND}" stroke="${CONTROL_LINE}"/>` +
  text(x + 16, y + 29, 20, TEXT, value);

/** The three setup steps above a drawing of the key settings in the Stream Deck app. */
export function setupGallerySvg(): string {
  const live: PipelineFamilyTile = {
    kind: "pipelines",
    top: { state: "failed" },
    others: ["running", "success", "success"],
    overflow: 0,
    health: "ok",
  };
  return canvas(
    text(192, 128, 52, "#FFFFFF", "Connect your GitLab", BOLD) +
      text(192, 178, 25, MUTED, "gitlab.com or your own server. The token only needs to read.") +
      step(192, 1, "Install VibeTribe CI", "from the Marketplace") +
      step(722, 2, "Place the Pipelines key", "its settings open in the Stream Deck app") +
      step(1252, 3, "Add token and projects", "a personal access token with read_api") +
      `<rect x="192" y="400" width="1536" height="470" rx="14" fill="${PANEL}" stroke="${LINE}"/>` +
      text(
        232,
        452,
        22,
        TEXT,
        `VibeTribe: <tspan font-weight="normal" fill="${MUTED}">Pipelines</tspan>`,
        BOLD,
      ) +
      `<line x1="232" y1="476" x2="1688" y2="476" stroke="${LINE}"/>` +
      tileImage(live, 232, 510, 150) +
      text(460, 530, 24, TEXT, "GitLab pipelines", BOLD) +
      text(460, 566, 20, MUTED, "Signed in as h2k.") +
      text(460, 625, 20, TEXT, "Address") +
      field(620, 596, 520, "https://gitlab.com") +
      text(460, 689, 20, TEXT, "Projects") +
      text(620, 689, 20, TEXT, "• shop-api (main)") +
      text(880, 689, 20, TEXT, "• web-app (main)") +
      field(620, 716, 520, "group/project") +
      button(1160, 716, 100, "Add") +
      text(460, 809, 20, TEXT, "Token") +
      field(620, 780, 520, "••••••••••••••••••••") +
      button(1160, 780, 150, "Save token"),
  );
}
