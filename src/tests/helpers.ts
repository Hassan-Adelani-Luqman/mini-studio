import type { ClipTransition, OverlayElement, TimelineClip, TimelineDocument } from '../types/studio';

export function makeClip(
  id: string,
  startTime: number,
  duration: number,
  extra: Partial<TimelineClip> = {},
): TimelineClip {
  return {
    id,
    assetId: 'asset-golden-coast',
    name: id,
    startTime,
    duration,
    sourceStart: 2,
    color: { presetId: 'original', intensity: 1, overrides: {} },
    ...extra,
  };
}

export function makeTransition(
  fromClipId: string,
  toClipId: string,
  duration = 1,
  extra: Partial<ClipTransition> = {},
): ClipTransition {
  return {
    id: `t-${fromClipId}-${toClipId}`,
    fromClipId,
    toClipId,
    type: 'cross-dissolve',
    duration,
    ...extra,
  };
}

export function makeOverlay(id: string, startTime: number, duration: number): OverlayElement {
  return {
    id,
    template: 'lower-third',
    startTime,
    duration,
    title: id,
    accentColor: '#6366F1',
    position: 'bottom-left',
    scale: 1,
    fadeIn: 0.4,
    fadeOut: 0.4,
  };
}

export function makeDoc(parts: Partial<TimelineDocument> = {}): TimelineDocument {
  return { clips: [], transitions: [], overlays: [], ...parts };
}

/** Deterministic PRNG (mulberry32) for property-style tests. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Clip spans as [start, end] pairs rounded to 1e-6, sorted, for readable assertions. */
export function spans(clips: readonly TimelineClip[]): [string, number, number][] {
  return [...clips]
    .sort((a, b) => a.startTime - b.startTime)
    .map((clip) => [
      clip.id,
      Math.round(clip.startTime * 1e6) / 1e6,
      Math.round((clip.startTime + clip.duration) * 1e6) / 1e6,
    ]);
}
