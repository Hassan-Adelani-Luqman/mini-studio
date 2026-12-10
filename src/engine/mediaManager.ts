/**
 * Unified frame provider for procedural scenes and imported videos (PROJECT_SPEC FR-1).
 *
 * Procedural scenes render into one canvas per layer role (A = outgoing / current, B = incoming)
 * and are only redrawn when the requested time changes.
 *
 * Imported videos get one <video> element per timeline clip, so an incoming clip keeps playing in
 * the same element after its transition ends (no hand-over glitch). While playing forward the
 * element plays natively at the shuttle rate and is only re-seeked when it drifts; while paused,
 * scrubbing or shuttling in reverse it is seeked, latest request wins, and `onFrameReady` fires
 * when the new frame is decoded so the engine can redraw.
 */
import type { LocalVideoMediaAsset, MediaAsset, ProceduralSceneId, TimelineClip } from '../types/studio';
import { clamp } from '../utils/math';
import { OUTPUT_HEIGHT, OUTPUT_WIDTH, type FrameImage, fitContain } from './compositing';
import { renderProceduralFrame } from './proceduralScenes';

export type LayerRole = 'A' | 'B';

export interface PlaybackHint {
  playing: boolean;
  /** Signed shuttle speed (negative = reverse). */
  speed: number;
}

interface SceneSlot {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  key: string | null;
  version: number;
}

interface VideoSlot {
  element: HTMLVideoElement;
  assetId: string;
  version: number;
  hasFrame: boolean;
  failed: boolean;
  /** Last position we asked a paused element to seek to (browsers may report a snapped time). */
  seekTarget: number | null;
  cleanup: () => void;
}

/** Drift tolerated while a video plays natively before it is re-seeked (seconds). */
const PLAYING_DRIFT_TOLERANCE = 0.3;
const PAUSED_SEEK_TOLERANCE = 0.5 / 30;

export class MediaManager {
  /** Called when an asynchronously decoded frame becomes available (seek finished, data loaded). */
  onFrameReady: (() => void) | null = null;

  private sceneWidth: number;
  private sceneHeight: number;
  private scenes: Record<LayerRole, SceneSlot> | null = null;
  private readonly videos = new Map<string, VideoSlot>();
  private versionCounter = 0;

  constructor(options: { sceneWidth?: number; sceneHeight?: number } = {}) {
    this.sceneWidth = options.sceneWidth ?? OUTPUT_WIDTH;
    this.sceneHeight = options.sceneHeight ?? OUTPUT_HEIGHT;
  }

  /** Resolution procedural scenes render at (the compositor scales them to the output). */
  setSceneResolution(width: number, height: number): void {
    if (width === this.sceneWidth && height === this.sceneHeight) return;
    this.sceneWidth = width;
    this.sceneHeight = height;
    if (this.scenes) {
      for (const slot of Object.values(this.scenes)) {
        slot.canvas.width = width;
        slot.canvas.height = height;
        slot.key = null;
      }
    }
  }

  getSceneResolution(): { width: number; height: number } {
    return { width: this.sceneWidth, height: this.sceneHeight };
  }

  /** The frame of `clip` at `sourceTime` (seconds into its source), or null if not decodable yet. */
  getFrame(
    clip: TimelineClip,
    asset: MediaAsset,
    sourceTime: number,
    role: LayerRole,
    hint: PlaybackHint,
  ): FrameImage | null {
    const time = clamp(sourceTime, 0, Math.max(0, asset.duration - 1 / 60));
    return asset.type === 'procedural'
      ? this.getSceneFrame(asset.proceduralId, time, role)
      : this.getVideoFrame(clip, asset, time, hint);
  }

  /** Seeks an upcoming clip's video ahead of time so its first frame is ready when it starts. */
  preroll(clip: TimelineClip, asset: MediaAsset, sourceTime: number): void {
    if (asset.type !== 'local-video') return;
    const slot = this.ensureVideo(clip, asset);
    const target = clamp(sourceTime, 0, Math.max(0, asset.duration - 1 / 60));
    const { element } = slot;
    if (element.paused && !element.seeking && Math.abs(element.currentTime - target) > 0.1) {
      slot.seekTarget = target;
      element.currentTime = target;
    }
  }

  /**
   * Renders each scene once in idle time so their cached background layers exist before playback
   * reaches them (otherwise the first frame of a scene costs a few extra milliseconds).
   */
  prewarmScenes(sceneIds: readonly ProceduralSceneId[]): void {
    const queue = [...new Set(sceneIds)];
    const scratch = document.createElement('canvas');
    scratch.width = this.sceneWidth;
    scratch.height = this.sceneHeight;
    const ctx = scratch.getContext('2d', { alpha: false });
    if (!ctx) return;
    const schedule = (task: () => void) => {
      // Safari has no requestIdleCallback.
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(task, { timeout: 1000 });
      else window.setTimeout(task, 32);
    };
    const step = () => {
      const sceneId = queue.shift();
      if (!sceneId) return;
      renderProceduralFrame(ctx, sceneId, 0, scratch.width, scratch.height);
      schedule(step);
    };
    schedule(step);
  }

  /** Pauses every clip video that is not in use this frame. */
  pauseAllExcept(activeClipIds: ReadonlySet<string>): void {
    for (const [clipId, slot] of this.videos) {
      if (!activeClipIds.has(clipId) && !slot.element.paused) slot.element.pause();
    }
  }

  /** Releases video elements of clips that no longer exist. */
  prune(liveClipIds: ReadonlySet<string>): void {
    for (const [clipId, slot] of this.videos) {
      if (!liveClipIds.has(clipId)) {
        slot.cleanup();
        this.videos.delete(clipId);
      }
    }
  }

  dispose(): void {
    for (const slot of this.videos.values()) slot.cleanup();
    this.videos.clear();
    this.scenes = null;
    this.onFrameReady = null;
  }

  // ─── Procedural ─────────────────────────────────────────────────────────────────────────────

  private ensureScenes(): Record<LayerRole, SceneSlot> {
    if (!this.scenes) {
      const create = (): SceneSlot => {
        const canvas = document.createElement('canvas');
        canvas.width = this.sceneWidth;
        canvas.height = this.sceneHeight;
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) throw new Error('Canvas 2D is unavailable');
        return { canvas, ctx, key: null, version: 0 };
      };
      this.scenes = { A: create(), B: create() };
    }
    return this.scenes;
  }

  private getSceneFrame(
    sceneId: ProceduralSceneId,
    time: number,
    role: LayerRole,
  ): FrameImage {
    const slot = this.ensureScenes()[role];
    const key = `${sceneId}@${time.toFixed(4)}`;
    if (slot.key !== key) {
      renderProceduralFrame(slot.ctx, sceneId, time, slot.canvas.width, slot.canvas.height);
      slot.key = key;
      this.versionCounter += 1;
      slot.version = this.versionCounter;
    }
    return { source: slot.canvas, width: slot.canvas.width, height: slot.canvas.height, version: slot.version };
  }

  // ─── Imported video ─────────────────────────────────────────────────────────────────────────

  private ensureVideo(clip: TimelineClip, asset: LocalVideoMediaAsset): VideoSlot {
    const existing = this.videos.get(clip.id);
    if (existing && existing.assetId === asset.id) return existing;
    existing?.cleanup();

    const element = document.createElement('video');
    element.muted = true;
    element.playsInline = true;
    element.preload = 'auto';
    element.src = asset.objectUrl;

    const slot: VideoSlot = {
      element,
      assetId: asset.id,
      version: 0,
      hasFrame: false,
      failed: false,
      seekTarget: null,
      cleanup: () => {
        element.removeEventListener('seeked', onFrame);
        element.removeEventListener('loadeddata', onFrame);
        element.removeEventListener('error', onError);
        element.pause();
        element.removeAttribute('src');
        element.load();
      },
    };
    const onFrame = () => {
      slot.hasFrame = true;
      this.versionCounter += 1;
      slot.version = this.versionCounter;
      this.onFrameReady?.();
    };
    const onError = () => {
      slot.failed = true;
      this.onFrameReady?.();
    };
    element.addEventListener('seeked', onFrame);
    element.addEventListener('loadeddata', onFrame);
    element.addEventListener('error', onError);
    this.videos.set(clip.id, slot);
    return slot;
  }

  private getVideoFrame(
    clip: TimelineClip,
    asset: LocalVideoMediaAsset,
    time: number,
    hint: PlaybackHint,
  ): FrameImage | null {
    const slot = this.ensureVideo(clip, asset);
    if (slot.failed) return null;
    const { element } = slot;

    if (hint.playing && hint.speed > 0) {
      if (element.playbackRate !== hint.speed) element.playbackRate = hint.speed;
      const drift = Math.abs(element.currentTime - time);
      slot.seekTarget = null;
      if (element.paused) {
        if (drift > PAUSED_SEEK_TOLERANCE) element.currentTime = time;
        element.play().catch(() => {
          // Muted playback is always allowed; a rejection here only means it was interrupted.
        });
      } else if (drift > PLAYING_DRIFT_TOLERANCE) {
        element.currentTime = time;
      }
      if (!element.paused && element.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        slot.hasFrame = true;
        this.versionCounter += 1;
        slot.version = this.versionCounter;
      }
    } else {
      if (!element.paused) element.pause();
      const reference = slot.seekTarget ?? element.currentTime;
      if (!element.seeking && Math.abs(reference - time) > PAUSED_SEEK_TOLERANCE) {
        slot.seekTarget = time;
        element.currentTime = time;
      }
    }

    if (!slot.hasFrame || element.videoWidth === 0) return null;
    return { source: element, width: element.videoWidth, height: element.videoHeight, version: slot.version };
  }
}

// ─── Import ─────────────────────────────────────────────────────────────────────────────────────

export const ACCEPTED_VIDEO_TYPES = 'video/mp4,video/webm,video/quicktime';
const ACCEPTED_EXTENSIONS = /\.(mp4|m4v|webm|mov)$/i;

export class MediaImportError extends Error {
  override readonly name = 'MediaImportError';
}

export function isAcceptedVideoFile(file: File): boolean {
  return ACCEPTED_VIDEO_TYPES.split(',').includes(file.type) || ACCEPTED_EXTENSIONS.test(file.name);
}

function waitForEvent(target: HTMLVideoElement, event: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new MediaImportError('Timed out while reading the video.'));
    }, timeoutMs);
    const onEvent = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new MediaImportError("Your browser can't play this video format. Try an MP4 (H.264) or WebM file."));
    };
    const cleanup = () => {
      window.clearTimeout(timer);
      target.removeEventListener(event, onEvent);
      target.removeEventListener('error', onError);
    };
    target.addEventListener(event, onEvent, { once: true });
    target.addEventListener('error', onError, { once: true });
  });
}

/**
 * Reads an imported file into a media asset: real duration and size from an offscreen <video>,
 * plus a poster thumbnail. The object URL lives on in the asset until project reset.
 */
export async function importLocalVideo(file: File, id: string): Promise<LocalVideoMediaAsset> {
  if (!isAcceptedVideoFile(file)) {
    throw new MediaImportError('Only MP4, WebM and MOV videos can be imported.');
  }
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    const metadata = waitForEvent(video, 'loadedmetadata', 15000);
    video.src = objectUrl;
    await metadata;

    // Files written by MediaRecorder often report an infinite duration until the end is probed.
    if (!Number.isFinite(video.duration)) {
      const probed = waitForEvent(video, 'durationchange', 15000);
      video.currentTime = Number.MAX_SAFE_INTEGER;
      await probed;
    }
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0 || video.videoWidth === 0) {
      throw new MediaImportError("This file doesn't contain a playable video track.");
    }

    const seeked = waitForEvent(video, 'seeked', 15000);
    video.currentTime = Math.min(1, duration * 0.25);
    await seeked;

    const poster = document.createElement('canvas');
    poster.width = 320;
    poster.height = 180;
    const ctx = poster.getContext('2d');
    if (ctx) {
      const [fitW, fitH] = fitContain(video.videoWidth, video.videoHeight, 16 / 9);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 320, 180);
      ctx.drawImage(video, (320 * (1 - fitW)) / 2, (180 * (1 - fitH)) / 2, 320 * fitW, 180 * fitH);
    }

    return {
      id,
      type: 'local-video',
      name: file.name.replace(/\.[^.]+$/, '') || 'Imported video',
      objectUrl,
      posterUrl: ctx ? poster.toDataURL('image/jpeg', 0.82) : undefined,
      duration,
      width: video.videoWidth,
      height: video.videoHeight,
      accentColor: '#38BDF8',
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error instanceof MediaImportError
      ? error
      : new MediaImportError("This video couldn't be read.");
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}
