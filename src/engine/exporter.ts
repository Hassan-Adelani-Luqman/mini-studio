/**
 * Client-side export (PROJECT_SPEC FR-8.2): a PNG of the current frame, and a real-time video
 * render through canvas.captureStream() + MediaRecorder. No server, no FFmpeg.
 *
 * The video render plays the timeline from 0 to the end while the RenderEngine paints each frame
 * into a 1280×720 export canvas (graded, overlays at full resolution, never the Before/After split
 * or UI). Recording is real time, so a 20s programme takes about 20s. If the tab is hidden,
 * animation frames stop, so recording pauses and resumes when the tab is visible again.
 */
import type { StudioStoreApi } from '../store/useStudioStore';
import { formatTimecode } from '../utils/timecode';
import { getTimelineDuration } from '../utils/timelineMath';
import { OUTPUT_HEIGHT, OUTPUT_WIDTH } from './compositing';
import type { PlaybackController } from './playbackController';
import type { RenderEngine } from './renderEngine';
import { WebmProgressReader } from './webmProgress';

export interface RecorderFormat {
  mimeType: string;
  extension: 'webm' | 'mp4';
  label: string;
}

const CANDIDATE_FORMATS: readonly RecorderFormat[] = [
  { mimeType: 'video/webm;codecs=vp9', extension: 'webm', label: 'WebM · VP9' },
  { mimeType: 'video/webm;codecs=vp8', extension: 'webm', label: 'WebM · VP8' },
  { mimeType: 'video/webm', extension: 'webm', label: 'WebM' },
  { mimeType: 'video/mp4', extension: 'mp4', label: 'MP4' },
];

export const EXPORT_FPS = 30;
export const EXPORT_BITRATE = 8_000_000;
/**
 * Ending a recording: captured frames reach the encoder late (0.4s to over 1s under load on a
 * 2015 laptop), and frames still queued when the recorder stops are lost. So after the programme
 * ends, the exporter keeps feeding the final frame and reads the WebM stream's own timestamps,
 * stopping as soon as the last programme frame has been encoded. When the stream can't be read
 * (MP4 on Safari), a fixed tail is used instead; a hard cap keeps it from ever hanging.
 */
export const EXPORT_TAIL_MS = 700;
const EXPORT_MAX_TAIL_MS = 5000;
/**
 * Wait until the encoded timestamps pass the programme end by this much (ms). Erring late means
 * at worst a brief hold of the final frame; erring early would cut the ending.
 */
const END_MARGIN_MS = 100;

/** First recording format this browser supports (WebM preferred, MP4 for Safari), or null. */
export function pickRecorderFormat(
  isTypeSupported: (mimeType: string) => boolean = (type) =>
    typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type),
): RecorderFormat | null {
  return CANDIDATE_FORMATS.find((format) => isTypeSupported(format.mimeType)) ?? null;
}

export function videoExportFileName(format: RecorderFormat): string {
  return `mini-studio-export.${format.extension}`;
}

/** `mini-studio-frame-00-03-12.png` for a snapshot at 00:03:12. */
export function snapshotFileName(time: number): string {
  return `mini-studio-frame-${formatTimecode(time).replaceAll(':', '-')}.png`;
}

/** Remaining wall-clock seconds for a real-time render (it can't go faster than the programme). */
export function estimateRemaining(progress: number, duration: number): number {
  return Math.max(0, (1 - Math.min(1, Math.max(0, progress))) * duration);
}

function createExportCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = OUTPUT_WIDTH;
  canvas.height = OUTPUT_HEIGHT;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas 2D is unavailable');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
  return { canvas, ctx };
}

/** The current frame as a 1280×720 PNG, or null if the preview isn't mounted. */
export async function exportSnapshot(engine: RenderEngine, time: number): Promise<Blob | null> {
  const { canvas, ctx } = createExportCanvas();
  if (!engine.renderSnapshot(ctx, time)) return null;
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

export interface VideoExportCallbacks {
  onProgress: (progress: number, time: number) => void;
  onPausedChange: (paused: boolean) => void;
  onComplete: (blob: Blob, format: RecorderFormat) => void;
  onError: (message: string) => void;
}

interface VideoExportDeps {
  engine: RenderEngine;
  playback: PlaybackController;
  store: StudioStoreApi;
  /** How long to keep feeding the final frame after playback ends (ms). Defaults to EXPORT_TAIL_MS. */
  tailMs?: number;
}

export class VideoExportJob {
  private readonly deps: VideoExportDeps;
  private readonly callbacks: VideoExportCallbacks;
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private readonly cleanups: (() => void)[] = [];
  private restore: { time: number; loop: boolean } | null = null;
  private cancelled = false;
  private finished = false;
  private suspended = false;
  /** Wall time of the first frame painted after recording started: the stream's time zero. */
  private firstFrameAt: number | null = null;
  private awaitingFirstFrame = false;
  private progressReader: WebmProgressReader | null = null;
  private readQueue: Promise<void> = Promise.resolve();

  constructor(deps: VideoExportDeps, callbacks: VideoExportCallbacks) {
    this.deps = deps;
    this.callbacks = callbacks;
  }

  start(format: RecorderFormat): void {
    const { engine, playback, store } = this.deps;
    const duration = getTimelineDuration(store.getState().doc);
    if (duration <= 0) {
      this.callbacks.onError('The timeline is empty: add a clip or element first.');
      return;
    }
    if (!engine.isMounted) {
      this.callbacks.onError('The preview is not ready yet. Try again in a moment.');
      return;
    }

    const { canvas, ctx } = createExportCanvas();
    try {
      this.stream = canvas.captureStream(EXPORT_FPS);
      this.recorder = new MediaRecorder(this.stream, {
        mimeType: format.mimeType,
        videoBitsPerSecond: EXPORT_BITRATE,
      });
    } catch {
      this.callbacks.onError("This browser can't record video from the canvas.");
      return;
    }

    const chunks: Blob[] = [];
    const reader = format.extension === 'webm' ? new WebmProgressReader() : null;
    this.progressReader = reader;
    this.recorder.ondataavailable = (event) => {
      if (event.data.size === 0) return;
      chunks.push(event.data);
      if (reader) {
        // Read in order: chunks are consecutive pieces of one stream.
        const data = event.data;
        this.readQueue = this.readQueue
          .then(async () => reader.push(new Uint8Array(await data.arrayBuffer())))
          .catch(() => {
            this.progressReader = null;
          });
      }
    };

    this.recorder.onstop = () => {
      this.teardown();
      if (this.cancelled) return;
      const blob = new Blob(chunks, { type: format.mimeType.split(';')[0] });
      if (blob.size === 0) this.callbacks.onError('The recording came out empty. Please try again.');
      else this.callbacks.onComplete(blob, format);
    };
    this.recorder.onerror = () => {
      this.teardown();
      this.callbacks.onError('Recording failed part-way through.');
    };

    // Render from the start, once through, without looping.
    const state = store.getState();
    this.restore = { time: playback.getTime(), loop: state.loopEnabled };
    if (state.loopEnabled) state.toggleLoop();
    playback.pause();
    playback.seek(0);
    // Stay locked to real time: a slow frame skips ahead instead of stretching the video.
    playback.setMaxTickSeconds(Number.POSITIVE_INFINITY);
    engine.setExportTarget(ctx);
    engine.renderNow(0);

    this.cleanups.push(
      playback.subscribeTime((time) => {
        // The engine has just painted this frame into the export canvas (it subscribed first).
        if (this.awaitingFirstFrame) {
          this.awaitingFirstFrame = false;
          this.firstFrameAt = performance.now();
        }
        this.callbacks.onProgress(time / duration, time);
      }),
      playback.subscribe(() => {
        // Playback stops by itself at the end of the programme.
        if (!playback.getState().isPlaying && !this.suspended && !this.cancelled) this.finish();
      }),
    );
    const onVisibility = () => this.setSuspended(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVisibility);
    this.cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));

    this.recorder.start(250);
    this.awaitingFirstFrame = true;
    playback.play();
  }

  /** Stops and discards the render, restoring the playhead and loop setting. */
  cancel(): void {
    if (this.finished || this.cancelled) return;
    this.cancelled = true;
    this.deps.playback.pause();
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    else this.teardown();
  }

  private setSuspended(hidden: boolean): void {
    const recorder = this.recorder;
    if (!recorder || this.finished || this.cancelled || hidden === this.suspended) return;
    this.suspended = hidden;
    if (hidden) {
      this.deps.playback.pause();
      if (recorder.state === 'recording') recorder.pause();
    } else {
      if (recorder.state === 'paused') recorder.resume();
      this.deps.playback.play();
    }
    this.callbacks.onPausedChange(hidden);
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.callbacks.onProgress(1, getTimelineDuration(this.deps.store.getState().doc));

    // Keep feeding the final frame (a canvas stream only emits frames when it changes) until the
    // encoder has written the programme's last frame, then stop.
    const { engine, playback } = this.deps;
    const recorder = this.recorder;
    const started = performance.now();
    // Timestamp the programme's final frame carries in the stream, plus a safety margin.
    const endInRecording = started - (this.firstFrameAt ?? started) + END_MARGIN_MS;
    const fixedTail = this.deps.tailMs ?? EXPORT_TAIL_MS;
    let lastRequest = started;
    const pump = () => {
      if (this.cancelled || !recorder || recorder.state === 'inactive') return;
      const now = performance.now();
      const reader = this.progressReader;
      const readable = reader !== null && reader.latestMs > Number.NEGATIVE_INFINITY;
      const caughtUp = readable ? reader.latestMs >= endInRecording : now - started >= fixedTail;
      if (caughtUp || now - started >= EXPORT_MAX_TAIL_MS) {
        recorder.stop();
        return;
      }
      engine.renderNow(playback.getTime());
      if (readable && now - lastRequest >= 100) {
        lastRequest = now;
        recorder.requestData();
      }
      window.requestAnimationFrame(pump);
    };
    window.requestAnimationFrame(pump);
  }

  private teardown(): void {
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.deps.engine.setExportTarget(null);
    this.deps.playback.setMaxTickSeconds(null);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    if (this.restore) {
      const { time, loop } = this.restore;
      this.restore = null;
      if (this.deps.store.getState().loopEnabled !== loop) this.deps.store.getState().toggleLoop();
      this.deps.playback.seek(time, { settle: true });
    }
  }
}
