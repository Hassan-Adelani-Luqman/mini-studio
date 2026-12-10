/** Time ruler tick spacing that adapts to the zoom level. */

export interface RulerScale {
  /** Seconds between labelled ticks. */
  major: number;
  /** Seconds between small ticks. */
  minor: number;
}

export interface RulerTick {
  time: number;
  major: boolean;
}

const SCALES: readonly RulerScale[] = [
  { major: 0.5, minor: 0.1 },
  { major: 1, minor: 0.2 },
  { major: 2, minor: 0.5 },
  { major: 5, minor: 1 },
  { major: 10, minor: 2 },
  { major: 15, minor: 5 },
  { major: 30, minor: 5 },
  { major: 60, minor: 10 },
  { major: 120, minor: 30 },
  { major: 300, minor: 60 },
  { major: 600, minor: 120 },
];

/** The finest scale whose labels are at least `minMajorPx` apart. */
export function chooseRulerScale(pxPerSecond: number, minMajorPx = 72): RulerScale {
  return SCALES.find((scale) => scale.major * pxPerSecond >= minMajorPx) ?? (SCALES[SCALES.length - 1] as RulerScale);
}

/**
 * Ticks from 0 to `endTime`. Minor ticks are dropped when closer than `minMinorPx`. Times are
 * computed from integer step counts so they never drift.
 */
export function computeRulerTicks(
  pxPerSecond: number,
  endTime: number,
  minMinorPx = 7,
): { scale: RulerScale; ticks: RulerTick[] } {
  const scale = chooseRulerScale(pxPerSecond);
  const showMinor = scale.minor * pxPerSecond >= minMinorPx;
  const step = showMinor ? scale.minor : scale.major;
  const perMajor = Math.round(scale.major / step);
  const count = Math.ceil(endTime / step + 1e-9);
  const ticks: RulerTick[] = [];
  for (let index = 0; index <= count; index += 1) {
    ticks.push({ time: Math.round(index * step * 1e6) / 1e6, major: index % perMajor === 0 });
  }
  return { scale, ticks };
}

/** `0:05`, `1:30`, or `0:02.5` when labels fall on half seconds. */
export function formatRulerLabel(seconds: number): string {
  const whole = Math.floor(seconds + 1e-6);
  const minutes = Math.floor(whole / 60);
  const secs = (whole % 60).toString().padStart(2, '0');
  const tenths = Math.round((seconds - whole) * 10);
  return tenths > 0 && tenths < 10 ? `${minutes}:${secs}.${tenths}` : `${minutes}:${secs}`;
}
