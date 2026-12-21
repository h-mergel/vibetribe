import { svgDoc } from "./svg";
import { C } from "./theme";

export interface EmptyTile {
  kind: "empty";
}

/** A key without content: a dashed square in the middle. */
export function empty(): string {
  return svgDoc(
    `<rect id="vt-empty" x="50" y="50" width="44" height="44" rx="12" fill="none" stroke="${C.line}" stroke-width="2" stroke-dasharray="5 6"/>`,
  );
}
