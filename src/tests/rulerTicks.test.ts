import { describe, expect, it } from 'vitest';
import { chooseRulerScale, computeRulerTicks, formatRulerLabel } from '../utils/rulerTicks';

describe('ruler ticks', () => {
  it('keeps labels at least ~72px apart at every zoom', () => {
    for (const pxPerSecond of [2, 8, 20, 45, 60, 120, 200]) {
      const { major } = chooseRulerScale(pxPerSecond);
      expect(major * pxPerSecond).toBeGreaterThanOrEqual(72);
    }
  });

  it('uses finer labels when zoomed in', () => {
    expect(chooseRulerScale(200).major).toBe(0.5);
    expect(chooseRulerScale(60).major).toBe(2);
    expect(chooseRulerScale(20).major).toBe(5);
  });

  it('marks every major tick and never drifts off the grid', () => {
    const { ticks, scale } = computeRulerTicks(60, 18);
    expect(scale).toEqual({ major: 2, minor: 0.5 });
    expect(ticks[0]).toEqual({ time: 0, major: true });
    expect(ticks.filter((tick) => tick.major).map((tick) => tick.time)).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
    expect(ticks.every((tick) => Math.abs(tick.time * 2 - Math.round(tick.time * 2)) < 1e-9)).toBe(true);
  });

  it('drops minor ticks closer than the requested spacing', () => {
    // At 2px/s minor ticks are 10s = 20px apart: kept by default, dropped when 30px is required.
    expect(computeRulerTicks(2, 600).ticks.some((tick) => !tick.major)).toBe(true);
    expect(computeRulerTicks(2, 600, 30).ticks.every((tick) => tick.major)).toBe(true);
  });

  it('formats labels as m:ss, with tenths for half-second marks', () => {
    expect(formatRulerLabel(0)).toBe('0:00');
    expect(formatRulerLabel(65)).toBe('1:05');
    expect(formatRulerLabel(2.5)).toBe('0:02.5');
  });
});
