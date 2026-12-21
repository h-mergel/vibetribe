import { describe, expect, it } from "vitest";
import { planOf } from "../scripts/plugin.mjs";

const CODE_BUILD = [
  ["pnpm", "--filter", "@vibetribe/plugin-code", "build"],
  ["tsx", "packages/plugin-code/scripts/bundled-profile.ts"],
];
const CI_BUILD = [["pnpm", "--filter", "@vibetribe/plugin-ci", "build"]];

describe("scripts/plugin.mjs", () => {
  it("builds Code without an argument and with code", () => {
    expect(planOf("plugin:build", [])).toEqual({ steps: CODE_BUILD });
    expect(planOf("plugin:build", ["code"])).toEqual({ steps: CODE_BUILD });
  });

  it("builds CI with ci", () => {
    expect(planOf("plugin:build", ["ci"])).toEqual({ steps: CI_BUILD });
  });

  it("packs each plugin by its directory and UUID", () => {
    expect(planOf("plugin:pack", [])).toEqual({
      steps: [
        ...CODE_BUILD,
        ["bash", "scripts/pack.sh", "packages/plugin-code", "dev.h2k.vibetribe"],
        [
          "tsx",
          "packages/plugin-code/scripts/marketplace-media.ts",
          "dist/dev.h2k.vibetribe/marketplace",
        ],
      ],
    });
    expect(planOf("plugin:pack", ["ci"])).toEqual({
      steps: [
        ...CI_BUILD,
        ["bash", "scripts/pack.sh", "packages/plugin-ci", "dev.h2k.vibetribe-ci"],
        [
          "tsx",
          "packages/plugin-ci/scripts/marketplace-media.ts",
          "dist/dev.h2k.vibetribe-ci/marketplace",
        ],
      ],
    });
  });

  it("deploys each plugin by its directory and UUID", () => {
    expect(planOf("plugin:deploy", ["ci"])).toEqual({
      steps: [
        ...CI_BUILD,
        ["bash", "scripts/deploy.sh", "packages/plugin-ci", "dev.h2k.vibetribe-ci"],
      ],
    });
    expect(planOf("plugin:deploy", [])).toEqual({
      steps: [
        ...CODE_BUILD,
        ["bash", "scripts/deploy.sh", "packages/plugin-code", "dev.h2k.vibetribe"],
      ],
    });
  });

  it("runs each plugin's drift check", () => {
    expect(planOf("drift", [])).toEqual({
      steps: [["tsx", "packages/plugin-code/scripts/drift.ts"]],
    });
    expect(planOf("drift", ["ci"])).toEqual({
      steps: [["tsx", "packages/plugin-ci/scripts/drift.ts"]],
    });
  });

  it("passes the remaining arguments to Code's tools", () => {
    expect(planOf("profile:layout", ["show", "/p"])).toEqual({
      steps: [["tsx", "packages/plugin-code/scripts/profile-files.ts", "show", "/p"]],
    });
    expect(planOf("deck:render", ["code", "s.jsonl", "--after", "300"])).toEqual({
      steps: [
        ["tsx", "packages/plugin-code/scripts/render-scenario.ts", "s.jsonl", "--after", "300"],
      ],
    });
    expect(planOf("plugin:headless", [])).toEqual({
      steps: [["tsx", "packages/plugin-code/src/headless.ts"]],
    });
  });

  it.each(["plugin:headless", "deck:render", "profile:layout"])(
    "%s is not available for ci",
    (command) => {
      expect(planOf(command, ["ci"])).toEqual({ error: `${command}: not available for ci` });
    },
  );

  it("refuses arguments the build steps would drop", () => {
    expect(planOf("plugin:deploy", ["ci", "extra"])).toEqual({
      error: "plugin:deploy: unexpected argument extra",
    });
  });

  it("refuses an unknown command", () => {
    expect(planOf("nope", [])).toEqual({ error: "unknown command nope" });
  });
});
