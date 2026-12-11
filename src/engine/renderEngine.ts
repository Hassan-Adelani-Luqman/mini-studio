/**
 * RenderEngine: draws the programme into the preview, imperatively (PROJECT_SPEC §5.1).
 *
 * Two stacked canvases inside a host element: the video layer (WebGL2 compositor, or the Canvas 2D
 * fallback) at 1280×720, and a transparent overlay layer sized to the host × devicePixelRatio for
 * crisp text. While playing it renders inside the PlaybackController's animation frame; while
 * paused it renders only when something changes (an edit, a seek, a decoded video frame), with
 * at most one render per animation frame.
 */
import { resolveEffectiveGrade } from '../data/colorPresets';
import { selectAllPresets, type StudioState, type StudioStoreApi } from '../store/useStudioStore';
import type { MediaAsset, TimelineClip } from '../types/studio';
import { getTimelineDuration, resolveFrameAt } from '../utils/timelineMath';
import { Canvas2DCompositor, drawOverlays, overlayFrameKey } from './canvasFallback';
import {
  OUTPUT_HEIGHT,
  OUTPUT_WIDTH,
  type CompositeFrame,
  type Compositor,
  type LayerInput,
  type RendererKind,
} from './compositing';
import type { LayerRole, MediaManager, PlaybackHint } from './mediaManager';
import type { PlaybackController } from './playbackController';
import { WebGLCompositor } from './webglCompositor';

export interface RenderEngineOptions {
  store: StudioStoreApi;
  playback: PlaybackController;
  media: MediaManager;
  /** Skip WebGL2 and use the Canvas 2D fallback (e.g. `?renderer=canvas`). */
  forceCanvas?: boolean;
}

export interface RenderStats {
  /** Cost of the last render in milliseconds (CPU side). */
  lastMs: number;
  /** Breakdown of the last render: sources (scene drawing, video sync), compositor, overlays. */
  phases: { sourcesMs: number; compositeMs: number; overlaysMs: number };
  /** Exponential moving average of render cost. */
  averageMs: number;
  frames: number;
}

/** How far ahead an upcoming imported clip is seeked so its first frame is ready (seconds). */
const PREROLL_SECONDS = 1.5;

export class RenderEngine {
  readonly stats: RenderStats = {
    lastMs: 0,
    phases: { sourcesMs: 0, compositeMs: 0, overlaysMs: 0 },
    averageMs: 0,
    frames: 0,
  };

  private readonly store: StudioStoreApi;
  private readonly playback: PlaybackController;
  private readonly media: MediaManager;
  private readonly forceCanvas: boolean;

  private host: HTMLElement | null = null;
  private compositor: Compositor | null = null;
  private overlayCanvas: HTMLCanvasElement | null = null;
  private overlayCtx: CanvasRenderingContext2D | null = null;
  /** What the overlay canvas currently shows; null forces a redraw. */
  private overlayDrawn: { overlays: unknown; key: string } | null = null;
  private resizeObserver: ResizeObserver | null = null;
  /** While exporting: every render also paints the clean programme frame here (1280×720). */
  private exportTarget: CanvasRenderingContext2D | null = null;
  private firstFrameMarked = false;
  private pendingFrame: number | null = null;
  private readonly cleanups: (() => void)[] = [];
  private readonly rendererListeners = new Set<(kind: RendererKind | null) => void>();

  constructor(options: RenderEngineOptions) {
    this.store = options.store;
    this.playback = options.playback;
    this.media = options.media;
    this.forceCanvas = options.forceCanvas ?? false;
  }

  get rendererKind(): RendererKind | null {
    return this.compositor?.kind ?? null;
  }

  subscribeRenderer(listener: (kind: RendererKind | null) => void): () => void {
    this.rendererListeners.add(listener);
    return () => this.rendererListeners.delete(listener);
  }

  mount(host: HTMLElement): void {
    if (this.host) this.unmount();
    this.host = host;

    this.installCompositor(this.forceCanvas);

    const overlay = document.createElement('canvas');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
    host.appendChild(overlay);
    this.overlayCanvas = overlay;
    this.overlayCtx = overlay.getContext('2d');
    this.overlayDrawn = null;

    this.resizeObserver = new ResizeObserver(() => {
      this.sizeOverlay();
      this.invalidate();
    });
    this.resizeObserver.observe(host);
    this.sizeOverlay();

    // While playing, render inside the playback tick; while paused (scrubbing, stepping), coalesce
    // seeks to one render per animation frame.
    this.cleanups.push(
      this.playback.subscribeTime((time) => {
        if (this.playback.getState().isPlaying) this.renderNow(time);
        else this.invalidate();
      }),
    );
    this.cleanups.push(
      this.store.subscribe((state, previous) => {
        if (state.doc.clips !== previous.doc.clips) {
          this.media.prune(new Set(state.doc.clips.map((clip) => clip.id)));
        }
        if (
          state.doc !== previous.doc ||
          state.assets !== previous.assets ||
          state.customPresets !== previous.customPresets ||
          state.beforeAfter !== previous.beforeAfter
        ) {
          this.invalidate();
        }
      }),
    );
    this.media.onFrameReady = () => this.invalidate();
    this.media.prewarmScenes(
      this.store
        .getState()
        .assets.flatMap((asset) => (asset.type === 'procedural' ? [asset.proceduralId] : [])),
    );

    // Canvas text needs the web font loaded; redraw overlays once it is.
    if ('fonts' in document) {
      void Promise.all([
        document.fonts.load(`600 34px "Inter Variable"`),
        document.fonts.load(`700 72px "Inter Variable"`),
      ]).then(() => {
        this.overlayDrawn = null;
        this.invalidate();
      });
    }

    this.renderNow(this.playback.getTime());
  }

  unmount(): void {
    if (this.pendingFrame !== null) window.cancelAnimationFrame(this.pendingFrame);
    this.pendingFrame = null;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.media.onFrameReady = null;
    this.media.pauseAllExcept(new Set());
    this.compositor?.dispose();
    this.compositor?.canvas.remove();
    this.compositor = null;
    this.overlayCanvas?.remove();
    this.overlayCanvas = null;
    this.overlayCtx = null;
    if (this.host) delete this.host.dataset.renderer;
    this.host = null;
    this.notifyRenderer();
  }

  /** Schedules one render on the next animation frame (coalesced). */
  invalidate(): void {
    if (!this.host || this.pendingFrame !== null) return;
    if (this.playback.getState().isPlaying) return; // the playback tick renders anyway
    this.pendingFrame = window.requestAnimationFrame(() => {
      this.pendingFrame = null;
      this.renderNow(this.playback.getTime());
    });
  }

  /** Is a preview mounted (and so able to render exports)? */
  get isMounted(): boolean {
    return this.compositor !== null;
  }

  /**
   * While set, each render also paints the finished programme frame (graded, no Before/After split,
   * overlays at full resolution, no UI) into `ctx`, which must be 1280×720. Used by video export.
   */
  setExportTarget(ctx: CanvasRenderingContext2D | null): void {
    this.exportTarget = ctx;
  }

  /** Renders the programme at `time` into `ctx` (1280×720), then restores the preview. */
  renderSnapshot(ctx: CanvasRenderingContext2D, time: number): boolean {
    if (!this.compositor) return false;
    const previous = this.exportTarget;
    this.exportTarget = ctx;
    this.renderNow(time);
    this.exportTarget = previous;
    // The preview may be showing the Before/After split: put it back.
    this.renderNow(time);
    return true;
  }

  renderNow(time: number): void {
    if (!this.compositor) return;
    const started = performance.now();
    const state = this.store.getState();
    const duration = getTimelineDuration(state.doc);
    // Hold the last frame at the very end instead of cutting to black.
    const frameTime = duration > 0 ? Math.min(time, duration - 1e-3) : time;

    const activeClips = new Set<string>();
    const frame = this.composeFrame(state, frameTime, activeClips);
    const composed = performance.now();
    const split = !this.exportTarget && state.beforeAfter.enabled ? state.beforeAfter.split : -1;
    this.compositor.render(frame, split);
    if (this.exportTarget) this.paintExportFrame(this.exportTarget, state, time);
    const composited = performance.now();
    if (!this.firstFrameMarked) {
      this.firstFrameMarked = true;
      performance.mark('mini-studio:first-frame');
    }
    this.media.pauseAllExcept(activeClips);
    this.prerollUpcoming(state, time);
    this.renderOverlays(state, time);

    const finished = performance.now();
    this.stats.phases.sourcesMs = composed - started;
    this.stats.phases.compositeMs = composited - composed;
    this.stats.phases.overlaysMs = finished - composited;
    const elapsed = finished - started;
    this.stats.lastMs = elapsed;
    this.stats.averageMs = this.stats.frames === 0 ? elapsed : this.stats.averageMs * 0.92 + elapsed * 0.08;
    this.stats.frames += 1;
  }

  // ─── Frame composition ──────────────────────────────────────────────────────────────────────

  private composeFrame(state: StudioState, time: number, activeClips: Set<string>): CompositeFrame {
    const source = resolveFrameAt(state.doc, time);
    if (source.kind === 'empty') return { kind: 'empty' };
    const presets = selectAllPresets(state);
    const playbackState = this.playback.getState();
    const hint: PlaybackHint = { playing: playbackState.isPlaying, speed: playbackState.speed };

    const layer = (clip: TimelineClip, sourceTime: number, role: LayerRole): LayerInput => {
      activeClips.add(clip.id);
      const asset = state.assets.find((candidate) => candidate.id === clip.assetId);
      return {
        image: asset ? this.media.getFrame(clip, asset, sourceTime, role, hint) : null,
        grade: resolveEffectiveGrade(clip.color, presets),
      };
    };

    if (source.kind === 'clip') {
      return { kind: 'single', a: layer(source.clip, source.sourceTime, 'A') };
    }
    return {
      kind: 'transition',
      a: layer(source.from, source.fromSourceTime, 'A'),
      b: layer(source.to, source.toSourceTime, 'B'),
      type: source.transition.type,
      progress: source.progress,
    };
  }

  private prerollUpcoming(state: StudioState, time: number): void {
    const { isPlaying, speed } = this.playback.getState();
    if (!isPlaying || speed <= 0) return;
    const upcoming = state.doc.clips.find(
      (clip) => clip.startTime > time && clip.startTime - time <= PREROLL_SECONDS * speed,
    );
    if (!upcoming) return;
    const asset: MediaAsset | undefined = state.assets.find((candidate) => candidate.id === upcoming.assetId);
    if (asset?.type !== 'local-video') return;
    const transition = state.doc.transitions.find((item) => item.toClipId === upcoming.id);
    const lead = transition && transition.type !== 'none' ? transition.duration / 2 : 0;
    this.media.preroll(upcoming, asset, upcoming.sourceStart - lead);
  }

  /** Copies the just-rendered video frame and draws overlays on top, at programme resolution. */
  private paintExportFrame(ctx: CanvasRenderingContext2D, state: StudioState, time: number): void {
    if (!this.compositor) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // Same task as the WebGL draw, so the (non-preserved) drawing buffer is still valid.
    ctx.drawImage(this.compositor.canvas, 0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
    drawOverlays(ctx, state.doc.overlays, time);
    ctx.restore();
  }

  // ─── Overlay layer ──────────────────────────────────────────────────────────────────────────

  private sizeOverlay(): void {
    const canvas = this.overlayCanvas;
    if (!canvas || !this.host) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const rect = this.host.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      this.overlayDrawn = null;
    }
  }

  private renderOverlays(state: StudioState, time: number): void {
    const ctx = this.overlayCtx;
    const canvas = this.overlayCanvas;
    if (!ctx || !canvas) return;
    const { overlays } = state.doc;
    const key = overlayFrameKey(overlays, time);
    if (this.overlayDrawn?.overlays === overlays && this.overlayDrawn.key === key) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(canvas.width / OUTPUT_WIDTH, 0, 0, canvas.height / OUTPUT_HEIGHT, 0, 0);
    drawOverlays(ctx, overlays, time);
    this.overlayDrawn = { overlays, key };
  }

  // ─── Compositor lifecycle ───────────────────────────────────────────────────────────────────

  private installCompositor(forceCanvas: boolean): void {
    const host = this.host;
    if (!host) return;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';

    const webgl = forceCanvas ? null : WebGLCompositor.create(canvas, () => this.handleContextLost());
    if (webgl) {
      this.compositor = webgl;
    } else {
      // A canvas that tried WebGL can't switch to 2D, so the fallback always gets a fresh one.
      const fallbackCanvas = forceCanvas ? canvas : (canvas.cloneNode(false) as HTMLCanvasElement);
      this.compositor = new Canvas2DCompositor(fallbackCanvas);
    }
    host.prepend(this.compositor.canvas);
    host.dataset.renderer = this.compositor.kind;
    this.notifyRenderer();
  }

  private handleContextLost(): void {
    if (!this.host || this.compositor?.kind !== 'webgl2') return;
    const lost = this.compositor;
    this.compositor = null;
    lost.dispose();
    lost.canvas.remove();
    this.installCompositor(true);
    this.renderNow(this.playback.getTime());
  }

  private notifyRenderer(): void {
    for (const listener of this.rendererListeners) listener(this.rendererKind);
  }
}
