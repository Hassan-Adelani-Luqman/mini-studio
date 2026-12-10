import { describe, expect, it } from 'vitest';
import {
  ceilToFrame,
  floorToFrame,
  formatSeconds,
  formatTimecode,
  secondsToFrames,
  snapToFrame,
} from '../utils/timecode';

describe('formatTimecode', () => {
  it('formats MM:SS:FF at 30fps', () => {
    expect(formatTimecode(0)).toBe('00:00:00');
    expect(formatTimecode(1)).toBe('00:01:00');
    expect(formatTimecode(1.5)).toBe('00:01:15');
    expect(formatTimecode(61 + 29 / 30)).toBe('01:01:29');
  });

  it('lands on the right frame despite float error', () => {
    // 7 frames accumulated by repeated addition is 0.23333333333333334 or 0.2333333333333333.
    let time = 0;
    for (let frame = 0; frame < 7; frame += 1) time += 1 / 30;
    expect(formatTimecode(time)).toBe('00:00:07');
    expect(formatTimecode(0.1 * 3)).toBe('00:00:09');
  });

  it('keeps counting minutes past an hour and treats bad input as zero', () => {
    expect(formatTimecode(75 * 60)).toBe('75:00:00');
    expect(formatTimecode(-3)).toBe('00:00:00');
    expect(formatTimecode(Number.NaN)).toBe('00:00:00');
  });
});

describe('frame helpers', () => {
  it('converts and snaps to the 30fps grid', () => {
    expect(secondsToFrames(2)).toBe(60);
    expect(snapToFrame(1.01)).toBeCloseTo(1, 10);
    expect(snapToFrame(1.02)).toBeCloseTo(31 / 30, 10);
    expect(floorToFrame(1.049)).toBeCloseTo(31 / 30, 10);
    expect(ceilToFrame(1.001)).toBeCloseTo(31 / 30, 10);
    expect(ceilToFrame(1)).toBe(1);
  });

  it('formats compact durations', () => {
    expect(formatSeconds(0.75)).toBe('0.75s');
    expect(formatSeconds(1.5)).toBe('1.5s');
    expect(formatSeconds(2)).toBe('2s');
    expect(formatSeconds(12.34)).toBe('12.3s');
  });
});
