/** comfortable (default): fewer elements, larger type; compact: every mandatory content of the brief. */
export type Variant = "comfortable" | "compact";

export const VARIANTS: readonly Variant[] = ["comfortable", "compact"];

export const DEFAULT_VARIANT: Variant = "comfortable";

export interface RenderOptions {
  variant?: Variant;
}
