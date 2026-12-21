// Twin of `isObj` and `isFiniteNumber` in `@vibetribe/protocol`: infra and protocol depend on nothing, and the reporter must not pull in infra.
export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const isFiniteNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
