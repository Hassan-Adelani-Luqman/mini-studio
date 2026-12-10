/** Tolerance for comparing timeline positions (seconds). Well below one frame (1/30 s). */
export const EPSILON = 1e-6;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/**
 * Rounds to microsecond precision so repeated additions (ripple shifts, trims) never drift into
 * values like 5.999999999999999.
 */
export function roundTime(seconds: number): number {
  return Math.round(seconds * 1e6) / 1e6;
}

export function approxEqual(a: number, b: number, tolerance = EPSILON): boolean {
  return Math.abs(a - b) <= tolerance;
}
