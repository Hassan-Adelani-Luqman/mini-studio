/** Timeline frame rate. Timecodes, frame stepping and edit points all use this grid. */
export const FPS = 30;
export const FRAME_DURATION = 1 / FPS;

/** Absorbs float error before flooring to a frame index (a thousandth of a frame). */
const FRAME_EPSILON = 1e-3;

export function secondsToFrames(seconds: number, fps = FPS): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.floor(seconds * fps + FRAME_EPSILON);
}

export function framesToSeconds(frames: number, fps = FPS): number {
  return frames / fps;
}

/** Nearest frame boundary. Edit points (splits, trims, moves) land on this grid. */
export function snapToFrame(seconds: number, fps = FPS): number {
  return Math.round(seconds * fps) / fps;
}

function pad2(value: number): string {
  return value.toString().padStart(2, '0');
}

/** `MM:SS:FF` at 30fps. Minutes keep counting past 59 (e.g. `75:00:00`). Negative input reads `00:00:00`. */
export function formatTimecode(seconds: number, fps = FPS): string {
  const totalFrames = secondsToFrames(seconds, fps);
  const frames = totalFrames % fps;
  const totalSeconds = Math.floor(totalFrames / fps);
  return `${pad2(Math.floor(totalSeconds / 60))}:${pad2(totalSeconds % 60)}:${pad2(frames)}`;
}

/** Compact duration label for inspectors and clip blocks: `0.75s`, `4.2s`, `12s`. */
export function formatSeconds(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const rounded = safe >= 10 ? Math.round(safe * 10) / 10 : Math.round(safe * 100) / 100;
  return `${rounded}s`;
}

/** Last frame boundary at or before `seconds`. */
export function floorToFrame(seconds: number, fps = FPS): number {
  return Math.floor(seconds * fps + FRAME_EPSILON) / fps;
}

/** First frame boundary at or after `seconds` (used to append clips after a non-aligned end). */
export function ceilToFrame(seconds: number, fps = FPS): number {
  return Math.ceil(seconds * fps - FRAME_EPSILON) / fps;
}
