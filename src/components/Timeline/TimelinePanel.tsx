/**
 * Multi-track timeline (PROJECT_SPEC FR-2, §6.2): toolbar, scrubbable ruler, Elements and Video
 * tracks, transition seams and a full-height playhead.
 *
 * Rendering is React; gestures are imperative. Every gesture handler is stable and reads fresh
 * state from the store at call time, so memoised clip blocks never re-render because of a
 * handler, and drags run begin → update → commit transactions (one undo step each). The
 * playhead, snap guide and razor line are moved by writing transforms to DOM refs, so playback
 * and scrubbing never re-render this component.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ELEMENT_TEMPLATES } from '../../data/elementTemplates';
import { ORIGINAL_PRESET_ID } from '../../data/colorPresets';
import { playback } from '../../engine/runtime';
import { selectAllPresets, studioStore, useStudioStore } from '../../store/useStudioStore';
import type { OverlayElement, OverlayTemplateType, TimelineClip } from '../../types/studio';
import { ASSET_DRAG_TYPE, ELEMENT_DRAG_TYPE, hasDragType } from '../../ui/dragTypes';
import { reportSplit } from '../../ui/editActions';
import { importVideoFiles } from '../../ui/mediaImport';
import { registerTimelineFit } from '../../ui/timelineViewport';
import { approxEqual, clamp } from '../../utils/math';
import { trackPointerDrag } from '../../utils/pointerDrag';
import { snapToFrame } from '../../utils/timecode';
import {
  ZOOM_FIT_MIN,
  ZOOM_MAX,
  ZOOM_MIN,
  assignOverlayLanes,
  collectSnapTargets,
  computeFitZoom,
  computeSnapDelta,
  computeSnapTime,
  findAdjacentSeams,
  findClipAtTime,
  getTimelineDuration,
  type Seam,
  type SnapResult,
} from '../../utils/timelineMath';
import { createAutoScroller } from './autoScroll';
import { TimeRuler } from './TimeRuler';
import { TimelineClipItem, TransitionSeam, type ClipZone } from './TimelineClipItem';
import { TimelineOverlayItem } from './TimelineOverlayItem';
import { TimelineToolbar } from './TimelineToolbar';
import {
  RULER_HEIGHT,
  TIMELINE_TAIL_SECONDS,
  TRACK_HEADER_WIDTH,
  VIDEO_TRACK_HEIGHT,
  overlayTrackHeight,
} from './timelineLayout';

function isTemplateType(value: string): value is OverlayTemplateType {
  return ELEMENT_TEMPLATES.some((template) => template.type === value);
}

function setLine(element: HTMLElement | null, time: number | null): void {
  if (!element) return;
  if (time === null) {
    element.style.display = 'none';
    return;
  }
  element.style.display = 'block';
  element.style.transform = `translate3d(${time * studioStore.getState().pxPerSecond}px,0,0)`;
}

export function TimelinePanel() {
  const doc = useStudioStore((state) => state.doc);
  const assets = useStudioStore((state) => state.assets);
  const selection = useStudioStore((state) => state.selection);
  const activeTool = useStudioStore((state) => state.activeTool);
  const pxPerSecond = useStudioStore((state) => state.pxPerSecond);
  const presets = useStudioStore(selectAllPresets);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const originRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const playheadCapRef = useRef<HTMLDivElement>(null);
  const snapGuideRef = useRef<HTMLDivElement>(null);
  const razorLineRef = useRef<HTMLDivElement>(null);
  /** Where the next zoom change should stay fixed: a time and its offset in the visible area. */
  const zoomAnchorRef = useRef<{ time: number; viewportX: number } | null>(null);
  const previousZoomRef = useRef(pxPerSecond);
  const fittedRef = useRef(false);
  const [viewportWidth, setViewportWidth] = useState(0);

  const duration = getTimelineDuration(doc);
  const contentWidth = Math.max(
    viewportWidth - TRACK_HEADER_WIDTH,
    (duration + TIMELINE_TAIL_SECONDS) * pxPerSecond,
  );
  const { laneById, laneCount } = useMemo(() => assignOverlayLanes(doc.overlays), [doc.overlays]);
  const seams = useMemo(() => findAdjacentSeams(doc.clips), [doc.clips]);
  const assetById = useMemo(() => new Map(assets.map((asset) => [asset.id, asset])), [assets]);
  const clipById = useMemo(() => new Map(doc.clips.map((clip) => [clip.id, clip])), [doc.clips]);
  const overlayHeight = overlayTrackHeight(laneCount);

  // ─── Coordinates & helpers (stable: refs and store only) ───────────────────────────────────

  const timeAtClientX = useCallback((clientX: number): number => {
    const origin = originRef.current;
    if (!origin) return 0;
    return (clientX - origin.getBoundingClientRect().left) / studioStore.getState().pxPerSecond;
  }, []);

  const snapEdges = useCallback((edges: number[], exclude: ReadonlySet<string>): SnapResult => {
    const state = studioStore.getState();
    if (!state.snapEnabled) return { delta: 0, target: null };
    const reference = state.history.transactionBase ?? state.doc;
    const targets = collectSnapTargets(reference, { playhead: playback.getTime(), excludeIds: exclude });
    return computeSnapDelta(edges, targets, state.pxPerSecond);
  }, []);

  const showSnapGuide = useCallback((time: number | null) => setLine(snapGuideRef.current, time), []);

  /** Razor cut position under the pointer: on the frame grid, or on the playhead when close. */
  const razorTimeAt = useCallback(
    (clientX: number): number => {
      const state = studioStore.getState();
      const time = timeAtClientX(clientX);
      if (state.snapEnabled) {
        const snap = computeSnapTime(time, [playback.getTime()], state.pxPerSecond);
        if (snap.target !== null) return snap.target;
      }
      return snapToFrame(time);
    },
    [timeAtClientX],
  );

  // ─── Playhead ───────────────────────────────────────────────────────────────────────────────

  const positionPlayhead = useCallback((time: number) => {
    const transform = `translate3d(${time * studioStore.getState().pxPerSecond}px,0,0)`;
    if (playheadRef.current) playheadRef.current.style.transform = transform;
    if (playheadCapRef.current) playheadCapRef.current.style.transform = transform;
  }, []);

  useLayoutEffect(() => {
    positionPlayhead(playback.getTime());
    return playback.subscribeTime((time) => {
      positionPlayhead(time);
      const scroller = scrollerRef.current;
      const { isPlaying, speed } = playback.getState();
      if (!scroller || !isPlaying) return;
      // Follow the playhead a page at a time while playing.
      const zoom = studioStore.getState().pxPerSecond;
      const visible = scroller.clientWidth - TRACK_HEADER_WIDTH;
      const x = time * zoom - scroller.scrollLeft;
      if (speed > 0 && (x > visible - 24 || x < 0)) scroller.scrollLeft = time * zoom - visible * 0.1;
      else if (speed < 0 && (x < 24 || x > visible)) scroller.scrollLeft = time * zoom - visible * 0.9;
    });
  }, [positionPlayhead]);

  // ─── Zoom: fit, anchoring, wheel ────────────────────────────────────────────────────────────

  const fitToView = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const state = studioStore.getState();
    zoomAnchorRef.current = { time: 0, viewportX: 0 };
    state.setPxPerSecond(
      computeFitZoom(getTimelineDuration(state.doc), scroller.clientWidth - TRACK_HEADER_WIDTH),
    );
    scroller.scrollLeft = 0;
  }, []);

  useEffect(() => registerTimelineFit(fitToView), [fitToView]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const observer = new ResizeObserver(() => {
      setViewportWidth(scroller.clientWidth);
      if (!fittedRef.current && scroller.clientWidth > TRACK_HEADER_WIDTH) {
        fittedRef.current = true;
        fitToView();
      }
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [fitToView]);

  // Keep the anchor (pointer for wheel zoom, else the playhead if visible, else the centre) fixed.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const previous = previousZoomRef.current;
    previousZoomRef.current = pxPerSecond;
    if (!scroller || previous === pxPerSecond) return;
    const visible = scroller.clientWidth - TRACK_HEADER_WIDTH;
    let anchor = zoomAnchorRef.current;
    zoomAnchorRef.current = null;
    if (!anchor) {
      const playheadX = playback.getTime() * previous - scroller.scrollLeft;
      anchor =
        playheadX >= 0 && playheadX <= visible
          ? { time: playback.getTime(), viewportX: playheadX }
          : { time: (scroller.scrollLeft + visible / 2) / previous, viewportX: visible / 2 };
    }
    scroller.scrollLeft = Math.max(0, anchor.time * pxPerSecond - anchor.viewportX);
    positionPlayhead(playback.getTime());
  }, [pxPerSecond, positionPlayhead]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return; // plain wheel scrolls natively
      event.preventDefault();
      const state = studioStore.getState();
      const current = state.pxPerSecond;
      const next = clamp(current * Math.exp(-event.deltaY * 0.0025), Math.min(current, ZOOM_MIN), ZOOM_MAX);
      const rect = scroller.getBoundingClientRect();
      zoomAnchorRef.current = {
        time: timeAtClientX(event.clientX),
        viewportX: event.clientX - rect.left - TRACK_HEADER_WIDTH,
      };
      state.setPxPerSecond(Math.max(ZOOM_FIT_MIN, next));
    };
    scroller.addEventListener('wheel', onWheel, { passive: false });
    return () => scroller.removeEventListener('wheel', onWheel);
  }, [timeAtClientX]);

  // ─── Gestures ───────────────────────────────────────────────────────────────────────────────

  const handleRulerPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      if (playback.getState().isPlaying) playback.pause();
      const startTime = playback.getTime();
      let pointerX = event.clientX;
      const scrub = () => {
        const state = studioStore.getState();
        const time = clamp(timeAtClientX(pointerX), 0, getTimelineDuration(state.doc));
        const snap = state.snapEnabled
          ? computeSnapTime(time, collectSnapTargets(state.doc), state.pxPerSecond)
          : { time, target: null };
        showSnapGuide(snap.target);
        playback.seek(snap.target !== null ? snap.time : snapToFrame(time));
      };
      scrub();
      const autoScroll = createAutoScroller(() => scrollerRef.current, scrub);
      trackPointerDrag(event, {
        threshold: 0,
        onMove: ({ clientX }) => {
          pointerX = clientX;
          autoScroll.update(clientX);
          scrub();
        },
        onEnd: ({ cancelled }) => {
          autoScroll.stop();
          showSnapGuide(null);
          if (cancelled) playback.seek(startTime);
          playback.commitScrub();
        },
      });
    },
    [timeAtClientX, showSnapGuide],
  );

  /** Shared move / trim drag for clips and overlays. */
  const dragItem = useCallback(
    (
      event: ReactPointerEvent<HTMLElement>,
      item: { id: string; startTime: number; duration: number },
      zone: ClipZone,
      apply: (zone: ClipZone, time: number) => void,
      landedEdges: () => number[],
    ) => {
      const state = studioStore.getState();
      state.beginTransaction();
      const grabTime = timeAtClientX(event.clientX);
      const exclude = new Set([item.id]);
      let pointerX = event.clientX;
      const update = () => {
        const delta = timeAtClientX(pointerX) - grabTime;
        let snapTarget: number | null;
        if (zone === 'body') {
          const start = item.startTime + delta;
          const snap = snapEdges([start, start + item.duration], exclude);
          apply(zone, start + snap.delta);
          snapTarget = snap.target;
        } else {
          const edge = (zone === 'start' ? item.startTime : item.startTime + item.duration) + delta;
          const snap = snapEdges([edge], exclude);
          apply(zone, edge + snap.delta);
          snapTarget = snap.target;
        }
        // Only show the guide if the item really landed on it (it may be blocked by a neighbour).
        const landed =
          snapTarget !== null && landedEdges().some((edge) => approxEqual(edge, snapTarget, 1e-4));
        showSnapGuide(landed ? snapTarget : null);
      };
      const autoScroll = createAutoScroller(() => scrollerRef.current, update);
      trackPointerDrag(event, {
        threshold: zone === 'body' ? 3 : 0,
        onMove: ({ clientX }) => {
          pointerX = clientX;
          autoScroll.update(clientX);
          update();
        },
        onEnd: ({ cancelled }) => {
          autoScroll.stop();
          showSnapGuide(null);
          const current = studioStore.getState();
          if (cancelled) current.cancelTransaction();
          else current.commitTransaction();
        },
      });
    },
    [timeAtClientX, snapEdges, showSnapGuide],
  );

  const handleClipPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>, clip: TimelineClip, zone: ClipZone) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      const state = studioStore.getState();
      if (state.activeTool === 'razor' && zone === 'body') {
        reportSplit(state.splitClipAt(clip.id, razorTimeAt(event.clientX)));
        return;
      }
      state.select({ type: 'clip', id: clip.id });
      const edgesOf = () => {
        const current = studioStore.getState().doc.clips.find((candidate) => candidate.id === clip.id);
        return current ? [current.startTime, current.startTime + current.duration] : [];
      };
      dragItem(
        event,
        clip,
        zone,
        (dragZone, time) => {
          const store = studioStore.getState();
          if (dragZone === 'body') store.moveClip(clip.id, time);
          else store.trimClip(clip.id, dragZone, time);
        },
        edgesOf,
      );
    },
    [dragItem, razorTimeAt],
  );

  const handleOverlayPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>, overlay: OverlayElement, zone: ClipZone) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      studioStore.getState().select({ type: 'overlay', id: overlay.id });
      const edgesOf = () => {
        const current = studioStore.getState().doc.overlays.find((item) => item.id === overlay.id);
        return current ? [current.startTime, current.startTime + current.duration] : [];
      };
      dragItem(
        event,
        overlay,
        zone,
        (dragZone, time) => {
          const store = studioStore.getState();
          if (dragZone === 'body') store.moveOverlay(overlay.id, time);
          else store.trimOverlay(overlay.id, dragZone, time);
        },
        edgesOf,
      );
    },
    [dragItem],
  );

  const handleSeamActivate = useCallback((seam: Seam) => {
    const state = studioStore.getState();
    const existing = state.doc.transitions.find(
      (item) => item.fromClipId === seam.fromClipId && item.toClipId === seam.toClipId,
    );
    if (existing) state.select({ type: 'transition', id: existing.id });
    else state.setSeamTransition(seam.fromClipId, seam.toClipId, 'cross-dissolve');
  }, []);

  const selectClip = useCallback((id: string) => studioStore.getState().select({ type: 'clip', id }), []);
  const selectOverlay = useCallback((id: string) => studioStore.getState().select({ type: 'overlay', id }), []);

  const clearOnBackground = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button === 0) studioStore.getState().clearSelection();
  }, []);

  const handleVideoLanePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const state = studioStore.getState();
      if (state.activeTool !== 'razor') return;
      const time = razorTimeAt(event.clientX);
      setLine(razorLineRef.current, findClipAtTime(state.doc.clips, time) ? time : null);
    },
    [razorTimeAt],
  );
  const hideRazorLine = useCallback(() => setLine(razorLineRef.current, null), []);

  // ─── Drops from the inspector libraries and the desktop ────────────────────────────────────

  /** Drop position under the pointer: snapped like a drag, else on the frame grid. */
  const dropTimeAt = useCallback(
    (clientX: number): number => {
      const time = Math.max(0, timeAtClientX(clientX));
      const snap = snapEdges([time], new Set());
      return snap.target ?? snapToFrame(time);
    },
    [timeAtClientX, snapEdges],
  );

  const handleOverlayLaneDragOver = useCallback(
    (event: ReactDragEvent<HTMLDivElement>) => {
      if (!hasDragType(event, ELEMENT_DRAG_TYPE)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      showSnapGuide(dropTimeAt(event.clientX));
    },
    [dropTimeAt, showSnapGuide],
  );

  const handleOverlayLaneDrop = useCallback(
    (event: ReactDragEvent<HTMLDivElement>) => {
      const type = event.dataTransfer.getData(ELEMENT_DRAG_TYPE);
      showSnapGuide(null);
      if (!isTemplateType(type)) return;
      event.preventDefault();
      studioStore.getState().addOverlay(type, dropTimeAt(event.clientX));
    },
    [dropTimeAt, showSnapGuide],
  );

  const handleVideoLaneDragOver = useCallback(
    (event: ReactDragEvent<HTMLDivElement>) => {
      if (!hasDragType(event, ASSET_DRAG_TYPE) && !hasDragType(event, 'Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      showSnapGuide(dropTimeAt(event.clientX));
    },
    [dropTimeAt, showSnapGuide],
  );

  const handleVideoLaneDrop = useCallback(
    (event: ReactDragEvent<HTMLDivElement>) => {
      showSnapGuide(null);
      const atTime = dropTimeAt(event.clientX);
      const assetId = event.dataTransfer.getData(ASSET_DRAG_TYPE);
      if (assetId) {
        event.preventDefault();
        studioStore.getState().addClipFromAsset(assetId, atTime);
        return;
      }
      if (event.dataTransfer.files.length > 0) {
        event.preventDefault();
        void importVideoFiles(Array.from(event.dataTransfer.files), { addToTimeline: true, atTime });
      }
    },
    [dropTimeAt, showSnapGuide],
  );

  const hideDropGuide = useCallback(() => showSnapGuide(null), [showSnapGuide]);

  useEffect(() => {
    if (activeTool !== 'razor') setLine(razorLineRef.current, null);
  }, [activeTool]);

  // ─── Render ─────────────────────────────────────────────────────────────────────────────────

  const gradeLabelOf = (clip: TimelineClip): string | null => {
    const { presetId, intensity, overrides } = clip.color;
    const tweaked = Object.keys(overrides).length > 0;
    if (presetId === ORIGINAL_PRESET_ID) return tweaked ? 'Adjusted' : null;
    const name = presets.find((preset) => preset.id === presetId)?.name ?? 'Preset';
    return `${name}${intensity < 0.995 ? ` ${Math.round(intensity * 100)}%` : ''}${tweaked ? ' +' : ''}`;
  };

  return (
    <section
      aria-label="Timeline"
      className="flex h-[250px] shrink-0 flex-col border-t border-line bg-panel"
    >
      <TimelineToolbar />
      <div ref={scrollerRef} className="relative min-h-0 flex-1 overflow-auto overscroll-contain">
        <div className="relative min-h-full" style={{ width: TRACK_HEADER_WIDTH + contentWidth }}>
          <div className="sticky top-0 z-40 flex">
            <div
              className="sticky left-0 z-10 shrink-0 border-r border-b border-line bg-panel"
              style={{ width: TRACK_HEADER_WIDTH, height: RULER_HEIGHT }}
            />
            <TimeRuler
              width={contentWidth}
              pxPerSecond={pxPerSecond}
              onPointerDown={handleRulerPointerDown}
              playheadCapRef={playheadCapRef}
            />
          </div>

          <div className="flex border-b border-line">
            <TrackHeader code="T2" name="Elements" height={overlayHeight} tone="overlay" />
            <div
              role="group"
              aria-label="Elements track"
              onPointerDown={clearOnBackground}
              onDragOver={handleOverlayLaneDragOver}
              onDragLeave={hideDropGuide}
              onDrop={handleOverlayLaneDrop}
              className="relative"
              style={{ width: contentWidth, height: overlayHeight }}
            >
              {doc.overlays.map((overlay) => (
                <TimelineOverlayItem
                  key={overlay.id}
                  overlay={overlay}
                  lane={laneById[overlay.id] ?? 0}
                  selected={selection.type === 'overlay' && selection.id === overlay.id}
                  pxPerSecond={pxPerSecond}
                  onPointerDown={handleOverlayPointerDown}
                  onActivate={selectOverlay}
                />
              ))}
              {doc.overlays.length === 0 ? (
                <EmptyLaneHint>Add titles and captions from the Elements tab</EmptyLaneHint>
              ) : null}
            </div>
          </div>

          <div className="flex border-b border-line">
            <TrackHeader code="T1" name="Video" height={VIDEO_TRACK_HEIGHT} tone="video" />
            <div
              ref={originRef}
              role="group"
              aria-label="Video track"
              onPointerDown={clearOnBackground}
              onPointerMove={handleVideoLanePointerMove}
              onPointerLeave={hideRazorLine}
              onDragOver={handleVideoLaneDragOver}
              onDragLeave={hideDropGuide}
              onDrop={handleVideoLaneDrop}
              className="relative"
              style={{ width: contentWidth, height: VIDEO_TRACK_HEIGHT }}
            >
              {doc.clips.map((clip) => (
                <TimelineClipItem
                  key={clip.id}
                  clip={clip}
                  asset={assetById.get(clip.assetId)}
                  selected={selection.type === 'clip' && selection.id === clip.id}
                  pxPerSecond={pxPerSecond}
                  gradeLabel={gradeLabelOf(clip)}
                  razor={activeTool === 'razor'}
                  onPointerDown={handleClipPointerDown}
                  onActivate={selectClip}
                />
              ))}
              {seams.map((seam) => {
                const transition = doc.transitions.find(
                  (item) => item.fromClipId === seam.fromClipId && item.toClipId === seam.toClipId,
                );
                return (
                  <TransitionSeam
                    key={`${seam.fromClipId}>${seam.toClipId}`}
                    seam={seam}
                    transition={transition}
                    selected={Boolean(transition && selection.type === 'transition' && selection.id === transition.id)}
                    pxPerSecond={pxPerSecond}
                    fromName={clipById.get(seam.fromClipId)?.name ?? 'clip'}
                    toName={clipById.get(seam.toClipId)?.name ?? 'clip'}
                    onActivate={handleSeamActivate}
                  />
                );
              })}
              {doc.clips.length === 0 ? (
                <EmptyLaneHint>Add clips from the Media tab, or import a video</EmptyLaneHint>
              ) : null}
              <div
                ref={razorLineRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 z-[6] hidden w-px bg-danger shadow-[0_0_6px_rgba(248,113,113,0.85)]"
              />
            </div>
          </div>

          <div
            ref={snapGuideRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 z-20 hidden w-px bg-snap shadow-[0_0_6px_rgba(56,189,248,0.9)]"
            style={{ left: TRACK_HEADER_WIDTH }}
          />
          <div
            ref={playheadRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 z-20 -ml-[0.75px] w-[1.5px] bg-playhead will-change-transform"
            style={{ left: TRACK_HEADER_WIDTH }}
          />
        </div>
      </div>
    </section>
  );
}

function TrackHeader({
  code,
  name,
  height,
  tone,
}: {
  code: string;
  name: string;
  height: number;
  tone: 'video' | 'overlay';
}) {
  return (
    <div
      className="sticky left-0 z-30 flex shrink-0 items-center gap-2 border-r border-line bg-panel px-3"
      style={{ width: TRACK_HEADER_WIDTH, height }}
    >
      <span
        className={`rounded px-1 py-px font-mono text-[10px] font-semibold ${
          tone === 'video' ? 'bg-clip-selected/20 text-[#a5b4fc]' : 'bg-overlay-selected/15 text-overlay-selected'
        }`}
      >
        {code}
      </span>
      <span className="text-xs font-medium text-ink-muted">{name}</span>
    </div>
  );
}

function EmptyLaneHint({ children }: { children: string }) {
  return (
    <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-2xs text-ink-faint">
      {children}
    </span>
  );
}
