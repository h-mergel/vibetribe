import { healthFrame } from "./ring";
import { svgDoc } from "./svg";
import { C, type FrameHealth } from "./theme";

export interface BackTile {
  kind: "back";
  health?: FrameHealth;
}

/** The back key of a bundled profile: a return arrow (up, then left), plus the health frame when stale or missing. */
export function back(m: BackTile, thickFrame: number): string {
  return svgDoc(
    `${healthFrame(m.health, thickFrame)}<g id="vt-back-glyph"><path d="M99 105V56H45M62 39L45 56L62 73" fill="none" stroke="${C.ink}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></g>`,
  );
}
