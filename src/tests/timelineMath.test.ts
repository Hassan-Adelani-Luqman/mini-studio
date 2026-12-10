import { describe, expect, it } from 'vitest';
import type { TimelineClip } from '../types/studio';
import {
  MIN_CLIP_DURATION,
  assignOverlayLanes,
  clampTransitionDuration,
  collectSnapTargets,
  computeFitZoom,
  computeSnapDelta,
  computeSnapTime,
  deleteClip,
  findAdjacentSeams,
  findClipAtTime,
  getTimelineDuration,
  moveClip,
  normalizeTransitions,
  resolveFrameAt,
  rippleDeleteClip,
  splitAtTime,
  splitClip,
  splitClipInDocument,
  stepZoom,
  trimClip,
  trimOverlay,
  ZOOM_MAX,
  ZOOM_MIN,
} from '../utils/timelineMath';
import { makeClip, makeDoc, makeOverlay, makeTransition, seededRandom, spans } from './helpers';

const threeClips = () => [makeClip('a', 0, 6), makeClip('b', 6, 6), makeClip('c', 12, 6)];

describe('splitClip', () => {
  it('splits into two clips that tile the original exactly', () => {
    const clip = makeClip('a', 2, 6, { sourceStart: 1.5 });
    const result = splitClip(clip, 5, 'a2');
    expect(result).not.toBeNull();
    const [left, right] = result ?? [];
    expect(left).toMatchObject({ id: 'a', startTime: 2, duration: 3, sourceStart: 1.5 });
    expect(right).toMatchObject({ id: 'a2', startTime: 5, duration: 3, sourceStart: 4.5 });
  });

  it('snaps the cut to the 30fps frame grid', () => {
    const [left, right] = splitClip(makeClip('a', 0, 6), 3.01, 'a2') ?? [];
    expect(left?.duration).toBeCloseTo(3, 6);
    expect(right?.startTime).toBeCloseTo(3, 6);
  });

  it('keeps the grade on both halves as independent copies', () => {
    const clip = makeClip('a', 0, 6, {
      color: { presetId: 'golden-hour', intensity: 0.6, overrides: { exposure: 0.2 } },
    });
    const [left, right] = splitClip(clip, 3, 'a2') ?? [];
    expect(left?.color).toEqual(clip.color);
    expect(right?.color).toEqual(clip.color);
    expect(right?.color.overrides).not.toBe(clip.color.overrides);
  });

  it('refuses a cut that would leave a half under the minimum duration', () => {
    expect(splitClip(makeClip('a', 0, 6), 0.3, 'a2')).toBeNull();
    expect(splitClip(makeClip('a', 0, 6), 5.8, 'a2')).toBeNull();
    expect(splitClip(makeClip('a', 0, 6), MIN_CLIP_DURATION, 'a2')).not.toBeNull();
  });
});

describe('splitClipInDocument', () => {
  it('moves the outgoing transition to the new right-hand clip and keeps the incoming one', () => {
    const doc = makeDoc({
      clips: threeClips(),
      transitions: [makeTransition('a', 'b', 1), makeTransition('b', 'c', 1)],
    });
    const result = splitClipInDocument(doc, 'b', 9, 'b2');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(spans(result.doc.clips)).toEqual([
      ['a', 0, 6],
      ['b', 6, 9],
      ['b2', 9, 12],
      ['c', 12, 18],
    ]);
    const pairs = result.doc.transitions.map((t) => [t.fromClipId, t.toClipId]);
    expect(pairs).toContainEqual(['a', 'b']);
    expect(pairs).toContainEqual(['b2', 'c']);
    expect(pairs).not.toContainEqual(['b', 'c']);
  });

  it('clamps transitions whose clips got shorter', () => {
    const doc = makeDoc({
      clips: threeClips(),
      transitions: [makeTransition('a', 'b', 2), makeTransition('b', 'c', 2)],
    });
    const result = splitClipInDocument(doc, 'b', 8, 'b2');
    if (!result.ok) throw new Error('expected split');
    const incoming = result.doc.transitions.find((t) => t.toClipId === 'b');
    expect(incoming?.duration).toBeCloseTo(2 * 0.45, 6);
  });

  it('reports why a split did not happen', () => {
    const doc = makeDoc({ clips: [makeClip('a', 0, 6)] });
    expect(splitAtTime(doc, 8, 'x')).toEqual({ ok: false, reason: 'no-clip' });
    expect(splitAtTime(doc, 0.2, 'x')).toEqual({ ok: false, reason: 'too-close-to-edge' });
    expect(splitClipInDocument(doc, 'missing', 3, 'x')).toEqual({ ok: false, reason: 'no-clip' });
  });
});

describe('trimClip', () => {
  const sourceDuration = 20;

  it('trims the start edge, moving the in-point with it', () => {
    const clip = makeClip('a', 2, 6, { sourceStart: 3 });
    const trimmed = trimClip(clip, 'start', 4, sourceDuration, [clip]);
    expect(trimmed).toMatchObject({ startTime: 4, duration: 4, sourceStart: 5 });
  });

  it('trims the end edge, keeping start and in-point', () => {
    const clip = makeClip('a', 2, 6, { sourceStart: 3 });
    expect(trimClip(clip, 'end', 5, sourceDuration, [clip])).toMatchObject({
      startTime: 2,
      duration: 3,
      sourceStart: 3,
    });
  });

  it('enforces the minimum duration from either edge', () => {
    const clip = makeClip('a', 0, 6);
    expect(trimClip(clip, 'start', 10, sourceDuration, [clip]).duration).toBeCloseTo(MIN_CLIP_DURATION, 6);
    expect(trimClip(clip, 'end', -4, sourceDuration, [clip]).duration).toBeCloseTo(MIN_CLIP_DURATION, 6);
  });

  it('cannot extend past the source media or before timeline zero', () => {
    const clip = makeClip('a', 3, 6, { sourceStart: 2 });
    // Start edge: only 2s of head handle in the source.
    expect(trimClip(clip, 'start', -10, sourceDuration, [clip])).toMatchObject({
      startTime: 1,
      sourceStart: 0,
      duration: 8,
    });
    // End edge: source ends at 20s, in-point 2 → at most 18s long.
    expect(trimClip(clip, 'end', 100, sourceDuration, [clip]).duration).toBeCloseTo(18, 6);
    const early = makeClip('e', 1, 4, { sourceStart: 10 });
    expect(trimClip(early, 'start', -5, sourceDuration, [early]).startTime).toBe(0);
  });

  it('stops at neighboring clips instead of overlapping them', () => {
    const clips = threeClips();
    const [a, b] = clips as [TimelineClip, TimelineClip];
    expect(trimClip(b, 'start', 4, sourceDuration, clips).startTime).toBe(6);
    expect(trimClip(a, 'end', 8, sourceDuration, clips).duration).toBe(6);
  });

  it('trims overlays with a minimum length and no neighbor limits', () => {
    const overlay = makeOverlay('o', 2, 3);
    expect(trimOverlay(overlay, 'start', 4.9)).toMatchObject({ startTime: 4.5, duration: 0.5 });
    expect(trimOverlay(overlay, 'start', -2)).toMatchObject({ startTime: 0, duration: 5 });
    expect(trimOverlay(overlay, 'end', 9)).toMatchObject({ startTime: 2, duration: 7 });
  });
});

describe('delete and ripple delete', () => {
  it('delete leaves a gap and drops transitions touching the clip', () => {
    const doc = makeDoc({ clips: threeClips(), transitions: [makeTransition('a', 'b')] });
    const result = deleteClip(doc, 'b');
    expect(spans(result.clips)).toEqual([
      ['a', 0, 6],
      ['c', 12, 18],
    ]);
    expect(result.transitions).toEqual([]);
  });

  it('ripple delete closes the gap and leaves overlays where they are', () => {
    const doc = makeDoc({
      clips: threeClips(),
      transitions: [makeTransition('a', 'b'), makeTransition('b', 'c')],
      overlays: [makeOverlay('o', 13, 2)],
    });
    const result = rippleDeleteClip(doc, 'b');
    expect(spans(result.clips)).toEqual([
      ['a', 0, 6],
      ['c', 6, 12],
    ]);
    expect(result.transitions).toEqual([]);
    expect(result.overlays[0]?.startTime).toBe(13);
  });

  it('ripple delete keeps gaps that were already after the clip', () => {
    const doc = makeDoc({ clips: [makeClip('a', 0, 4), makeClip('b', 4, 4), makeClip('c', 10, 4)] });
    expect(spans(rippleDeleteClip(doc, 'a').clips)).toEqual([
      ['b', 0, 4],
      ['c', 6, 10],
    ]);
  });
});

describe('seams and transitions', () => {
  it('finds seams between touching clips, within the 0.05s tolerance', () => {
    const clips = [makeClip('a', 0, 4), makeClip('b', 4.04, 4), makeClip('c', 9, 3)];
    expect(findAdjacentSeams(clips)).toEqual([{ fromClipId: 'a', toClipId: 'b', time: 4.04 }]);
  });

  it('clamps transition duration to range and to 45% of the shorter clip', () => {
    const long = { startTime: 0, duration: 10 };
    expect(clampTransitionDuration(5, long, long)).toBe(2);
    expect(clampTransitionDuration(0.05, long, long)).toBe(0.2);
    expect(clampTransitionDuration(2, long, { startTime: 10, duration: 1 })).toBeCloseTo(0.45, 6);
  });

  it('normalization drops orphaned and opened-seam transitions and de-duplicates seams', () => {
    const clips = [makeClip('a', 0, 4), makeClip('b', 4, 4), makeClip('c', 9, 4)];
    const result = normalizeTransitions(clips, [
      makeTransition('a', 'b', 1),
      makeTransition('a', 'b', 1.5, { id: 'duplicate' }),
      makeTransition('b', 'c', 1),
      makeTransition('a', 'zzz', 1),
    ]);
    expect(result.map((t) => t.id)).toEqual(['t-a-b']);
  });
});

describe('resolveFrameAt', () => {
  const doc = makeDoc({
    clips: [makeClip('a', 0, 6, { sourceStart: 2 }), makeClip('b', 6, 6, { sourceStart: 1 }), makeClip('c', 14, 2)],
    transitions: [makeTransition('a', 'b', 1)],
  });

  it('centers a transition on the seam, using handles beyond the cut', () => {
    const before = resolveFrameAt(doc, 5.5);
    expect(before).toMatchObject({ kind: 'transition', progress: 0, fromSourceTime: 7.5, toSourceTime: 0.5 });
    const middle = resolveFrameAt(doc, 6);
    expect(middle).toMatchObject({ kind: 'transition', progress: 0.5 });
    const late = resolveFrameAt(doc, 6.25);
    expect(late.kind === 'transition' && late.progress).toBeCloseTo(0.75, 6);
  });

  it('resolves plain clips, gaps and the end of the programme', () => {
    expect(resolveFrameAt(doc, 3)).toMatchObject({ kind: 'clip', sourceTime: 5 });
    expect(resolveFrameAt(doc, 6.5)).toMatchObject({ kind: 'clip', sourceTime: 1.5 });
    expect(resolveFrameAt(doc, 13)).toEqual({ kind: 'empty' });
    expect(resolveFrameAt(doc, 16)).toEqual({ kind: 'empty' });
  });

  it('treats a "none" transition as a hard cut', () => {
    const hardCut = { ...doc, transitions: [makeTransition('a', 'b', 1, { type: 'none' })] };
    expect(resolveFrameAt(hardCut, 5.9)).toMatchObject({ kind: 'clip', clip: { id: 'a' } });
    expect(findClipAtTime(hardCut.clips, 6)?.id).toBe('b');
  });
});

describe('moveClip', () => {
  it('moves freely into empty space', () => {
    const clips = [makeClip('a', 0, 4), makeClip('b', 10, 4)];
    expect(spans(moveClip(clips, 'a', 5))).toEqual([
      ['a', 5, 9],
      ['b', 10, 14],
    ]);
  });

  it('never moves before zero', () => {
    expect(moveClip([makeClip('a', 3, 2)], 'a', -5)[0]?.startTime).toBe(0);
  });

  it('stops flush against a neighbor until its midpoint is passed', () => {
    const clips = [makeClip('a', 0, 4), makeClip('b', 6, 6)];
    expect(spans(moveClip(clips, 'a', 4.5))).toEqual([
      ['a', 2, 6],
      ['b', 6, 12],
    ]);
  });

  it('swaps with a touching neighbor once its midpoint is passed', () => {
    const result = moveClip(threeClips(), 'a', 4);
    expect(spans(result)).toEqual([
      ['b', 0, 6],
      ['a', 6, 12],
      ['c', 12, 18],
    ]);
  });

  it('swaps leftwards too', () => {
    const result = moveClip(threeClips(), 'c', 8);
    expect(spans(result)).toEqual([
      ['a', 0, 6],
      ['c', 6, 12],
      ['b', 12, 18],
    ]);
  });

  it('can reorder past several clips at once', () => {
    const clips = [...threeClips(), makeClip('d', 18, 6)];
    const result = moveClip(clips, 'a', 13);
    expect(spans(result)).toEqual([
      ['b', 0, 6],
      ['c', 6, 12],
      ['a', 12, 18],
      ['d', 18, 24],
    ]);
  });

  it('lands after the last clip, leaving its old place empty, when dragged into open track', () => {
    expect(spans(moveClip(threeClips(), 'a', 13))).toEqual([
      ['b', 6, 12],
      ['c', 12, 18],
      ['a', 18, 24],
    ]);
  });

  it('drops into a wide-enough gap past a neighbor without disturbing anything', () => {
    const clips = [makeClip('a', 0, 4), makeClip('b', 4, 4), makeClip('c', 20, 4)];
    const result = moveClip(clips, 'a', 6.5);
    expect(spans(result)).toEqual([
      ['b', 4, 8],
      ['a', 8, 12],
      ['c', 20, 24],
    ]);
  });

  it('never overlaps and never loses a clip (500 random drags)', () => {
    const random = seededRandom(42);
    for (let run = 0; run < 500; run += 1) {
      let cursor = 0;
      const clips = Array.from({ length: 2 + Math.floor(random() * 5) }, (_, index) => {
        cursor += Math.round(random() * 3 * 30) / 30;
        const duration = 0.5 + Math.round(random() * 6 * 30) / 30;
        const clip = makeClip(`c${index}`, cursor, duration);
        cursor += duration;
        return clip;
      });
      const target = clips[Math.floor(random() * clips.length)];
      if (!target) continue;
      const result = moveClip(clips, target.id, random() * (cursor + 6) - 3);

      expect(result.map((clip) => clip.id).sort()).toEqual(clips.map((clip) => clip.id).sort());
      for (const clip of result) {
        expect(clip.startTime).toBeGreaterThanOrEqual(0);
        expect(clip.duration).toBe(clips.find((c) => c.id === clip.id)?.duration);
      }
      for (let index = 1; index < result.length; index += 1) {
        const previous = result[index - 1];
        const current = result[index];
        if (!previous || !current) continue;
        expect(current.startTime).toBeGreaterThanOrEqual(previous.startTime + previous.duration - 1e-6);
      }
    }
  });
});

describe('snapping', () => {
  const targets = [0, 6, 12];

  it('snaps within 8px and reports the guide position', () => {
    // At 100px/s, 8px = 0.08s.
    expect(computeSnapTime(6.05, targets, 100)).toEqual({ time: 6, target: 6 });
    expect(computeSnapTime(6.1, targets, 100)).toEqual({ time: 6.1, target: null });
  });

  it('uses a screen-space threshold, so the time window widens when zoomed out', () => {
    // At 20px/s, 8px = 0.4s.
    expect(computeSnapTime(6.3, targets, 20).target).toBe(6);
  });

  it('snaps whichever dragged edge is closest', () => {
    // Clip 2.97–5.97: its end is 0.03s from 6, its start 2.97s from 0.
    const result = computeSnapDelta([2.97, 5.97], targets, 100);
    expect(result.target).toBe(6);
    expect(result.delta).toBeCloseTo(0.03, 6);
  });

  it('collects zero, the playhead and every edge except the dragged item', () => {
    const doc = makeDoc({ clips: threeClips(), overlays: [makeOverlay('o', 1, 2)] });
    expect(collectSnapTargets(doc, { playhead: 7.5, excludeIds: new Set(['b']) })).toEqual([
      0, 1, 3, 6, 7.5, 12, 18,
    ]);
  });
});

describe('overlay lanes, duration and zoom', () => {
  it('stacks overlapping overlays into lanes', () => {
    const { laneById, laneCount } = assignOverlayLanes([
      makeOverlay('x', 0, 4),
      makeOverlay('y', 2, 4),
      makeOverlay('z', 4, 2),
    ]);
    expect(laneById).toEqual({ x: 0, y: 1, z: 0 });
    expect(laneCount).toBe(2);
    expect(assignOverlayLanes([]).laneCount).toBe(1);
  });

  it('measures the programme to the last clip or overlay', () => {
    expect(getTimelineDuration(makeDoc({ clips: threeClips() }))).toBe(18);
    expect(getTimelineDuration(makeDoc({ clips: threeClips(), overlays: [makeOverlay('o', 17, 4)] }))).toBe(21);
  });

  it('fits the timeline to the track width and steps zoom within range', () => {
    expect(computeFitZoom(18, 1128, 48)).toBe(60);
    expect(computeFitZoom(600, 1000, 48)).toBe(2);
    expect(stepZoom(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
    expect(stepZoom(ZOOM_MIN, -1)).toBe(ZOOM_MIN);
    expect(stepZoom(10, -1)).toBe(10);
    expect(stepZoom(10, 1)).toBe(12.5);
  });
});
