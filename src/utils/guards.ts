/** Runtime type guards for data that arrives as `unknown` (localStorage, imported JSON). */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** `Array.isArray` without widening to `any[]`. */
export function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}
