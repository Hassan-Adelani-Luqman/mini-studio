/**
 * Pure timeline editing math: split, trim, move, delete, snap, seams and transitions.
 *
 * Every function takes plain data and returns new data without mutating its input, so results can
 * be pushed straight into the history stack. Invariants kept across all operations:
 * - video clips never overlap and are kept sorted by `startTime`;
 * - edit points land on the 30fps frame grid;
 * - a transition exists only on a seam (adjacent clips within 0.05s) and never exceeds 45% of the
 *   shorter of its two clips.
 */
import type {
  ClipTransition,
  OverlayElement,
  TimelineClip,
  TimelineDocument,
} from '../types/studio';
import { clamp, EPSILON, roundTime } from './math';
import { snapToFrame } from './timecode';

export const MIN_CLIP_DURATION = 0.5;
export const SEAM_TOLERANCE = 0.05;
export const TRANSITION_MIN_DURATION = 0.2;
export const TRANSITION_MAX_DURATION = 2.0;
export const TRANSITION_DEFAULT_DURATION = 1.0;
export const TRANSITION_MAX_CLIP_RATIO = 0.45;
export const OVERLAY_MAX_DURATION = 600;
export const SNAP_THRESHOLD_PX = 8;

/** Zoom range offered by the slider and zoom shortcuts (pixels per second). */
export const ZOOM_MIN = 20;
export const ZOOM_MAX = 200;
export const ZOOM_DEFAULT = 60;
/** Fit-to-View may go below ZOOM_MIN so that long imported videos still fit. */
export const ZOOM_FIT_MIN = 2;
export const ZOOM_STEP_FACTOR = 1.25;

export type TrimEdge = 'start' | 'end';

interface TimeSpan {
  startTime: number;
  duration: number;
}

export function spanEnd(span: TimeSpan): number {
  return span.startTime + span.duration;
}

export function sortByStart<T extends TimeSpan>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.startTime - b.startTime);
}

// ─── Queries ────────────────────────────────────────────────────────────────────────────────────

export function getVideoTrackEnd(clips: readonly TimelineClip[]): number {
  return clips.reduce((end, clip) => Math.max(end, spanEnd(clip)), 0);
}

/** Length of the whole programme: the later of the last clip and the last overlay. */
export function getTimelineDuration(doc: TimelineDocument): number {
  const overlayEnd = doc.overlays.reduce((end, overlay) => Math.max(end, spanEnd(overlay)), 0);
  return Math.max(getVideoTrackEnd(doc.clips), overlayEnd);
}

/** The clip covering `time` (start inclusive, end exclusive), if any. */
export function findClipAtTime(
  clips: readonly TimelineClip[],
  time: number,
): TimelineClip | undefined {
  return clips.find((clip) => time >= clip.startTime - EPSILON && time < spanEnd(clip) - EPSILON);
}

export function getActiveOverlays(
  overlays: readonly OverlayElement[],
  time: number,
): OverlayElement[] {
  return overlays.filter(
    (overlay) => time >= overlay.startTime - EPSILON && time < spanEnd(overlay) - EPSILON,
  );
}

// ─── Seams & transitions ────────────────────────────────────────────────────────────────────────

export interface Seam {
  fromClipId: string;
  toClipId: string;
  /** Timeline position of the cut (the incoming clip's start). */
  time: number;
}

export function isSeam(from: TimelineClip, to: TimelineClip): boolean {
  return (
    to.startTime > from.startTime && Math.abs(to.startTime - spanEnd(from)) <= SEAM_TOLERANCE + EPSILON
  );
}

/** Every pair of neighboring clips that touch (within 0.05s), in timeline order. */
export function findAdjacentSeams(clips: readonly TimelineClip[]): Seam[] {
  const sorted = sortByStart(clips);
  const seams: Seam[] = [];
  for (let index = 0; index < sorted.length - 1; index += 1) {
    const from = sorted[index];
    const to = sorted[index + 1];
    if (from && to && isSeam(from, to)) {
      seams.push({ fromClipId: from.id, toClipId: to.id, time: to.startTime });
    }
  }
  return seams;
}

/** Clamps to 0.2–2.0s, then to 45% of the shorter adjacent clip (which always wins). */
export function clampTransitionDuration(
  duration: number,
  from: TimeSpan,
  to: TimeSpan,
): number {
  const maxForClips = Math.min(from.duration, to.duration) * TRANSITION_MAX_CLIP_RATIO;
  const inRange = clamp(duration, TRANSITION_MIN_DURATION, TRANSITION_MAX_DURATION);
  return roundTime(Math.min(inRange, maxForClips));
}

/**
 * Drops transitions whose clips are gone or no longer touch, keeps at most one per seam, and
 * re-clamps every duration. Runs after every document edit.
 */
export function normalizeTransitions(
  clips: readonly TimelineClip[],
  transitions: readonly ClipTransition[],
): ClipTransition[] {
  const clipsById = new Map(clips.map((clip) => [clip.id, clip]));
  const usedFrom = new Set<string>();
  const usedTo = new Set<string>();
  const result: ClipTransition[] = [];

  for (const transition of transitions) {
    const from = clipsById.get(transition.fromClipId);
    const to = clipsById.get(transition.toClipId);
    if (!from || !to || !isSeam(from, to)) continue;
    if (usedFrom.has(from.id) || usedTo.has(to.id)) continue;
    usedFrom.add(from.id);
    usedTo.add(to.id);

    const duration = clampTransitionDuration(transition.duration, from, to);
    result.push(duration === transition.duration ? transition : { ...transition, duration });
  }
  return result;
}

/** Restores document invariants: clips sorted by start, transitions valid and clamped. */
export function normalizeDocument(doc: TimelineDocument): TimelineDocument {
  const clips = sortByStart(doc.clips);
  return { ...doc, clips, transitions: normalizeTransitions(clips, doc.transitions) };
}

// ─── Frame resolution (what the compositor draws at a given time) ───────────────────────────────

export type FrameSource =
  | { kind: 'empty' }
  | { kind: 'clip'; clip: TimelineClip; sourceTime: number }
  | {
      kind: 'transition';
      transition: ClipTransition;
      from: TimelineClip;
      to: TimelineClip;
      /** Normalized progress through the transition, 0 → 1. */
      progress: number;
      fromSourceTime: number;
      toSourceTime: number;
    };

/**
 * Resolves the programme at `time`. Transitions are centered on the seam: half before the cut
 * (the incoming clip plays from before its in-point) and half after (the outgoing clip plays past
 * its out-point). Source times may therefore fall outside a clip's trimmed range; the media layer
 * clamps them to what the source actually has.
 */
export function resolveFrameAt(doc: TimelineDocument, time: number): FrameSource {
  for (const transition of doc.transitions) {
    if (transition.type === 'none') continue;
    const from = doc.clips.find((clip) => clip.id === transition.fromClipId);
    const to = doc.clips.find((clip) => clip.id === transition.toClipId);
    if (!from || !to) continue;

    const windowStart = to.startTime - transition.duration / 2;
    const windowEnd = to.startTime + transition.duration / 2;
    if (time >= windowStart && time < windowEnd) {
      return {
        kind: 'transition',
        transition,
        from,
        to,
        progress: clamp((time - windowStart) / transition.duration, 0, 1),
        fromSourceTime: from.sourceStart + (time - from.startTime),
        toSourceTime: to.sourceStart + (time - to.startTime),
      };
    }
  }

  const clip = findClipAtTime(doc.clips, time);
  if (clip) return { kind: 'clip', clip, sourceTime: clip.sourceStart + (time - clip.startTime) };
  return { kind: 'empty' };
}

// ─── Split ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Splits a clip at `time` (snapped to the frame grid). Returns null if either half would be
 * shorter than MIN_CLIP_DURATION. The right half gets `newId` and an independent copy of the grade.
 */
export function splitClip(
  clip: TimelineClip,
  time: number,
  newId: string,
): [TimelineClip, TimelineClip] | null {
  const at = roundTime(snapToFrame(time));
  const leftDuration = roundTime(at - clip.startTime);
  const rightDuration = roundTime(spanEnd(clip) - at);
  if (leftDuration < MIN_CLIP_DURATION - EPSILON || rightDuration < MIN_CLIP_DURATION - EPSILON) {
    return null;
  }

  const left: TimelineClip = { ...clip, duration: leftDuration };
  const right: TimelineClip = {
    ...clip,
    id: newId,
    startTime: at,
    duration: rightDuration,
    sourceStart: roundTime(clip.sourceStart + leftDuration),
    color: { ...clip.color, overrides: { ...clip.color.overrides } },
  };
  return [left, right];
}

export type SplitResult =
  | { ok: true; doc: TimelineDocument; leftId: string; rightId: string }
  | { ok: false; reason: 'no-clip' | 'too-close-to-edge' };

/**
 * Splits `clipId` at `time`. The clip's outgoing transition moves to the new right-hand clip so it
 * stays on the same seam; the incoming transition stays on the left half.
 */
export function splitClipInDocument(
  doc: TimelineDocument,
  clipId: string,
  time: number,
  newId: string,
): SplitResult {
  const clip = doc.clips.find((candidate) => candidate.id === clipId);
  if (!clip || time <= clip.startTime + EPSILON || time >= spanEnd(clip) - EPSILON) {
    return { ok: false, reason: 'no-clip' };
  }
  const halves = splitClip(clip, time, newId);
  if (!halves) return { ok: false, reason: 'too-close-to-edge' };

  const [left, right] = halves;
  const clips = doc.clips.flatMap((candidate) => (candidate.id === clipId ? [left, right] : [candidate]));
  const transitions = doc.transitions.map((transition) =>
    transition.fromClipId === clipId ? { ...transition, fromClipId: newId } : transition,
  );
  return {
    ok: true,
    doc: normalizeDocument({ ...doc, clips, transitions }),
    leftId: left.id,
    rightId: right.id,
  };
}

/** Splits whichever clip is under `time` (the video track holds at most one clip per instant). */
export function splitAtTime(doc: TimelineDocument, time: number, newId: string): SplitResult {
  const clip = findClipAtTime(doc.clips, time);
  if (!clip) return { ok: false, reason: 'no-clip' };
  return splitClipInDocument(doc, clip.id, time, newId);
}

// ─── Delete ─────────────────────────────────────────────────────────────────────────────────────

/** Removes a clip and leaves a gap (rendered black). Transitions touching it are dropped. */
export function deleteClip(doc: TimelineDocument, clipId: string): TimelineDocument {
  const clips = doc.clips.filter((clip) => clip.id !== clipId);
  if (clips.length === doc.clips.length) return doc;
  return normalizeDocument({ ...doc, clips });
}

/**
 * Removes a clip and shifts every later clip on the video track left by its duration, closing the
 * gap. Overlays are on their own track and do not move. Orphaned transitions are dropped.
 */
export function rippleDeleteClip(doc: TimelineDocument, clipId: string): TimelineDocument {
  const removed = doc.clips.find((clip) => clip.id === clipId);
  if (!removed) return doc;

  const clips = doc.clips
    .filter((clip) => clip.id !== clipId)
    .map((clip) =>
      clip.startTime >= spanEnd(removed) - EPSILON
        ? { ...clip, startTime: roundTime(Math.max(0, clip.startTime - removed.duration)) }
        : clip,
    );
  return normalizeDocument({ ...doc, clips });
}

// ─── Trim ───────────────────────────────────────────────────────────────────────────────────────

function neighborBounds(
  clip: TimelineClip,
  clips: readonly TimelineClip[],
): { previousEnd: number; nextStart: number } {
  let previousEnd = 0;
  let nextStart = Number.POSITIVE_INFINITY;
  for (const other of clips) {
    if (other.id === clip.id) continue;
    if (spanEnd(other) <= clip.startTime + EPSILON) previousEnd = Math.max(previousEnd, spanEnd(other));
    else if (other.startTime >= spanEnd(clip) - EPSILON) nextStart = Math.min(nextStart, other.startTime);
  }
  return { previousEnd, nextStart };
}

/**
 * Moves one edge of a clip to `targetTime` (snapped to frames), keeping the opposite edge fixed.
 * Clamps so that the clip stays at least MIN_CLIP_DURATION long, stays within its source media
 * (`sourceDuration`), starts at or after 0 and does not overlap its neighbors.
 */
export function trimClip(
  clip: TimelineClip,
  edge: TrimEdge,
  targetTime: number,
  sourceDuration: number,
  clips: readonly TimelineClip[],
): TimelineClip {
  const { previousEnd, nextStart } = neighborBounds(clip, clips);
  const minDuration = Math.min(MIN_CLIP_DURATION, clip.duration);
  const end = spanEnd(clip);

  if (edge === 'start') {
    const lower = Math.max(0, previousEnd, clip.startTime - clip.sourceStart);
    const upper = end - minDuration;
    if (upper < lower - EPSILON) return clip;
    const start = roundTime(clamp(snapToFrame(targetTime), lower, upper));
    if (start === clip.startTime) return clip;
    return {
      ...clip,
      startTime: start,
      duration: roundTime(end - start),
      sourceStart: roundTime(clip.sourceStart + (start - clip.startTime)),
    };
  }

  const lower = clip.startTime + minDuration;
  const upper = Math.min(nextStart, clip.startTime + (sourceDuration - clip.sourceStart));
  if (upper < lower - EPSILON) return clip;
  const newEnd = clamp(snapToFrame(targetTime), lower, upper);
  const duration = roundTime(newEnd - clip.startTime);
  return duration === clip.duration ? clip : { ...clip, duration };
}

/** Overlay trims: minimum 0.5s, start ≥ 0. Overlays may overlap one another. */
export function trimOverlay(
  overlay: OverlayElement,
  edge: TrimEdge,
  targetTime: number,
): OverlayElement {
  const end = spanEnd(overlay);
  if (edge === 'start') {
    const start = roundTime(clamp(snapToFrame(targetTime), 0, end - MIN_CLIP_DURATION));
    return start === overlay.startTime
      ? overlay
      : { ...overlay, startTime: start, duration: roundTime(end - start) };
  }
  const newEnd = clamp(
    snapToFrame(targetTime),
    overlay.startTime + MIN_CLIP_DURATION,
    overlay.startTime + OVERLAY_MAX_DURATION,
  );
  const duration = roundTime(newEnd - overlay.startTime);
  return duration === overlay.duration ? overlay : { ...overlay, duration };
}

// ─── Move ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Moves a video clip so it starts at `proposedStart` (snapped to frames, never before 0) without
 * ever overlapping another clip:
 * 1. If the clip fits there, it simply moves (into a gap or past other clips).
 * 2. Otherwise it goes in the slot its leading edge (right edge when moving right, left edge when
 *    moving left) has reached, i.e. past every neighbor whose midpoint that edge has crossed,
 *    clamped flush against the clips on either side.
 * 3. If that slot is too narrow, the clip reorders: the clips it has passed slide over by its
 *    length to fill its old place, and it lands right behind them (a swap, for a single neighbor).
 * Always computed from the positions at drag start, so the result depends only on the pointer.
 */
export function moveClip(
  clips: readonly TimelineClip[],
  clipId: string,
  proposedStart: number,
): TimelineClip[] {
  const dragged = clips.find((clip) => clip.id === clipId);
  if (!dragged) return [...clips];

  const length = dragged.duration;
  const others = sortByStart(clips.filter((clip) => clip.id !== clipId));
  const withDraggedAt = (start: number, shifted: readonly TimelineClip[] = others) =>
    sortByStart([...shifted, { ...dragged, startTime: roundTime(start) }]);

  const start = Math.max(0, snapToFrame(proposedStart));
  const fits = others.every(
    (other) => start + length <= other.startTime + EPSILON || start >= spanEnd(other) - EPSILON,
  );
  if (fits) return withDraggedAt(start);

  const leadingEdge = start > dragged.startTime ? start + length : start;
  const targetIndex = others.filter(
    (other) => other.startTime + other.duration / 2 < leadingEdge,
  ).length;
  const originalIndex = others.filter((other) => other.startTime < dragged.startTime).length;

  const previous = others[targetIndex - 1];
  const next = others[targetIndex];
  const slotStart = previous ? spanEnd(previous) : 0;
  const slotEnd = next ? next.startTime : Number.POSITIVE_INFINITY;
  if (slotEnd - slotStart >= length - EPSILON) {
    return withDraggedAt(clamp(start, slotStart, slotEnd - length));
  }
  if (targetIndex === originalIndex) return withDraggedAt(dragged.startTime);

  if (targetIndex > originalIndex) {
    const passed = new Set(others.slice(originalIndex, targetIndex).map((clip) => clip.id));
    const lastPassed = others[targetIndex - 1];
    const landing = lastPassed ? spanEnd(lastPassed) - length : dragged.startTime;
    const shifted = others.map((clip) =>
      passed.has(clip.id) ? { ...clip, startTime: roundTime(clip.startTime - length) } : clip,
    );
    return withDraggedAt(landing, shifted);
  }

  const passed = new Set(others.slice(targetIndex, originalIndex).map((clip) => clip.id));
  const firstPassed = others[targetIndex];
  const landing = firstPassed ? firstPassed.startTime : dragged.startTime;
  const shifted = others.map((clip) =>
    passed.has(clip.id) ? { ...clip, startTime: roundTime(clip.startTime + length) } : clip,
  );
  return withDraggedAt(landing, shifted);
}

export function moveOverlay(overlay: OverlayElement, proposedStart: number): OverlayElement {
  const startTime = roundTime(Math.max(0, snapToFrame(proposedStart)));
  return startTime === overlay.startTime ? overlay : { ...overlay, startTime };
}

// ─── Snapping ───────────────────────────────────────────────────────────────────────────────────

export interface SnapResult {
  /** Offset to add to the dragged position (0 when nothing is in range). */
  delta: number;
  /** The time snapped to, for drawing the guide line; null when not snapped. */
  target: number | null;
}

/**
 * Finds the closest pairing of a dragged edge and a snap target within `thresholdPx` on screen.
 * The threshold is in pixels, so snapping feels the same at every zoom level.
 */
export function computeSnapDelta(
  edges: readonly number[],
  targets: readonly number[],
  pxPerSecond: number,
  thresholdPx = SNAP_THRESHOLD_PX,
): SnapResult {
  const thresholdSeconds = thresholdPx / pxPerSecond;
  let best: SnapResult = { delta: 0, target: null };
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const edge of edges) {
    for (const target of targets) {
      const distance = Math.abs(target - edge);
      if (distance <= thresholdSeconds + EPSILON && distance < bestDistance) {
        bestDistance = distance;
        best = { delta: target - edge, target };
      }
    }
  }
  return best;
}

export function computeSnapTime(
  time: number,
  targets: readonly number[],
  pxPerSecond: number,
  thresholdPx = SNAP_THRESHOLD_PX,
): { time: number; target: number | null } {
  const { delta, target } = computeSnapDelta([time], targets, pxPerSecond, thresholdPx);
  return { time: time + delta, target };
}

/** Snap targets: timeline start, the playhead, and every clip / overlay edge not being dragged. */
export function collectSnapTargets(
  doc: TimelineDocument,
  options: { playhead?: number; excludeIds?: ReadonlySet<string> } = {},
): number[] {
  const targets = new Set<number>([0]);
  if (options.playhead !== undefined) targets.add(options.playhead);
  for (const span of [...doc.clips, ...doc.overlays]) {
    if (options.excludeIds?.has(span.id)) continue;
    targets.add(span.startTime);
    targets.add(roundTime(spanEnd(span)));
  }
  return [...targets].sort((a, b) => a - b);
}

// ─── Overlay lanes ──────────────────────────────────────────────────────────────────────────────

/**
 * Packs overlapping overlays into stacked sub-rows (greedy interval partitioning), so the overlay
 * track can show every element. Lanes are display-only; draw order is the array order.
 */
export function assignOverlayLanes(overlays: readonly OverlayElement[]): {
  laneById: Record<string, number>;
  laneCount: number;
} {
  const laneEnds: number[] = [];
  const laneById: Record<string, number> = {};
  for (const overlay of sortByStart(overlays)) {
    let lane = laneEnds.findIndex((end) => end <= overlay.startTime + EPSILON);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(spanEnd(overlay));
    } else {
      laneEnds[lane] = spanEnd(overlay);
    }
    laneById[overlay.id] = lane;
  }
  return { laneById, laneCount: Math.max(1, laneEnds.length) };
}

// ─── Zoom ───────────────────────────────────────────────────────────────────────────────────────

/** Pixels-per-second that fits `duration` into the visible track width, minus some breathing room. */
export function computeFitZoom(duration: number, viewportWidthPx: number, paddingPx = 48): number {
  if (duration <= EPSILON || viewportWidthPx <= paddingPx) return ZOOM_DEFAULT;
  return clamp((viewportWidthPx - paddingPx) / duration, ZOOM_FIT_MIN, ZOOM_MAX);
}

/** One zoom step in or out. Stepping out never goes below ZOOM_MIN unless already below it (after Fit). */
export function stepZoom(current: number, direction: 1 | -1): number {
  const next = direction > 0 ? current * ZOOM_STEP_FACTOR : current / ZOOM_STEP_FACTOR;
  return clamp(next, Math.min(current, ZOOM_MIN), ZOOM_MAX);
}
