/**
 * Imperative playback clock (PROJECT_SPEC §5.1).
 *
 * Owns the current time, play state and J/K/L shuttle speed, outside React and outside the store.
 * Time subscribers (render engine, playhead, timecode) are called synchronously on every tick and
 * seek and update the canvas / DOM directly. State subscribers (play button, shuttle badge) only
 * hear about play / pause / speed changes, so React never re-renders during steady playback.
 */
import { FPS, secondsToFrames } from '../utils/timecode';

export interface PlaybackState {
  isPlaying: boolean;
  /** Signed rate: 1, 2, 4 forward; -1, -2, -4 reverse. 1 whenever paused. */
  speed: number;
}

export interface FrameScheduler {
  requestFrame(callback: (timestampMs: number) => void): number;
  cancelFrame(id: number): void;
}

export interface PlaybackControllerOptions {
  getDuration: () => number;
  getLoop: () => boolean;
  scheduler?: FrameScheduler;
}

export const MAX_SHUTTLE_SPEED = 4;
/** Longest step a single tick may take, so returning to a background tab doesn't jump ahead. */
const MAX_TICK_SECONDS = 0.1;

const browserScheduler: FrameScheduler = {
  requestFrame: (callback) => window.requestAnimationFrame(callback),
  cancelFrame: (id) => window.cancelAnimationFrame(id),
};

export class PlaybackController {
  private time = 0;
  private state: PlaybackState = { isPlaying: false, speed: 1 };
  private frameId: number | null = null;
  private lastTimestamp: number | null = null;
  private maxTickSeconds = MAX_TICK_SECONDS;
  private readonly timeListeners = new Set<(time: number) => void>();
  private readonly stateListeners = new Set<() => void>();
  private readonly settleListeners = new Set<(time: number) => void>();
  private readonly getDuration: () => number;
  private readonly getLoop: () => boolean;
  private readonly scheduler: FrameScheduler;

  constructor(options: PlaybackControllerOptions) {
    this.getDuration = options.getDuration;
    this.getLoop = options.getLoop;
    this.scheduler = options.scheduler ?? browserScheduler;
  }

  // ─── Reading & subscribing ──────────────────────────────────────────────────────────────────

  getTime(): number {
    return this.time;
  }

  /** Stable reference until play state or speed changes (safe for useSyncExternalStore). */
  getState = (): PlaybackState => this.state;

  /** Called on every time change, including each animation frame while playing. */
  subscribeTime(listener: (time: number) => void): () => void {
    this.timeListeners.add(listener);
    return () => this.timeListeners.delete(listener);
  }

  /** Called when play state or speed changes. */
  subscribe = (listener: () => void): (() => void) => {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  };

  /** Called when the playhead comes to rest: pause, frame step, end of a scrub, jumps. */
  onSettle(listener: (time: number) => void): () => void {
    this.settleListeners.add(listener);
    return () => this.settleListeners.delete(listener);
  }

  // ─── Transport ──────────────────────────────────────────────────────────────────────────────

  play(): void {
    this.startPlaying(1);
  }

  pause(): void {
    this.stopLoop();
    this.setState({ isPlaying: false, speed: 1 });
    this.settle();
  }

  toggle(): void {
    if (this.state.isPlaying) this.pause();
    else this.play();
  }

  /** L: play forward, then 2x and 4x on repeated presses. Reverses direction immediately. */
  shuttleForward(): void {
    const { isPlaying, speed } = this.state;
    this.startPlaying(!isPlaying || speed < 0 ? 1 : Math.min(MAX_SHUTTLE_SPEED, speed * 2));
  }

  /** J: play in reverse, then -2x and -4x on repeated presses. */
  shuttleReverse(): void {
    const { isPlaying, speed } = this.state;
    this.startPlaying(!isPlaying || speed > 0 ? -1 : Math.max(-MAX_SHUTTLE_SPEED, speed * 2));
  }

  /** K: stop shuttling. */
  shuttlePause(): void {
    this.pause();
  }

  /** Moves the playhead. Pass `settle: true` for a one-off jump (not a scrub in progress). */
  seek(time: number, options: { settle?: boolean } = {}): void {
    this.setTime(this.clampTime(time));
    if (options.settle) this.settle();
  }

  /** Marks the end of a scrub gesture. */
  commitScrub(): void {
    this.settle();
  }

  /** Steps whole frames on the 30fps grid, pausing playback first. */
  stepFrames(frames: number): void {
    if (this.state.isPlaying) {
      this.stopLoop();
      this.setState({ isPlaying: false, speed: 1 });
    }
    const frame = secondsToFrames(this.time) + frames;
    this.setTime(this.clampTime(frame / FPS));
    this.settle();
  }

  jumpToStart(): void {
    this.seek(0, { settle: true });
  }

  jumpToEnd(): void {
    if (this.state.isPlaying) this.pause();
    this.seek(this.getDuration(), { settle: true });
  }

  /**
   * Longest step one frame may take. Normal playback caps it so a long stall doesn't jump ahead;
   * export lifts the cap so the programme stays locked to real time even if frames are slow.
   */
  setMaxTickSeconds(seconds: number | null): void {
    this.maxTickSeconds = seconds ?? MAX_TICK_SECONDS;
  }

  /** Keeps the playhead inside the programme after an edit shortened it. */
  clampToDuration(): void {
    const duration = this.getDuration();
    if (this.time > duration) this.seek(duration, { settle: true });
  }

  dispose(): void {
    this.stopLoop();
    this.timeListeners.clear();
    this.stateListeners.clear();
    this.settleListeners.clear();
  }

  // ─── Internals ──────────────────────────────────────────────────────────────────────────────

  private clampTime(time: number): number {
    return Math.min(Math.max(0, time), Math.max(0, this.getDuration()));
  }

  private startPlaying(speed: number): void {
    const duration = this.getDuration();
    if (duration <= 0) return;
    if (speed > 0 && this.time >= duration - 1e-6) this.setTime(0);
    if (speed < 0 && this.time <= 1e-6) {
      if (!this.getLoop()) return;
      this.setTime(duration);
    }
    this.setState({ isPlaying: true, speed });
    if (this.frameId === null) {
      this.lastTimestamp = null;
      this.frameId = this.scheduler.requestFrame(this.tick);
    }
  }

  private stopLoop(): void {
    if (this.frameId !== null) this.scheduler.cancelFrame(this.frameId);
    this.frameId = null;
    this.lastTimestamp = null;
  }

  private readonly tick = (timestampMs: number): void => {
    this.frameId = null;
    if (!this.state.isPlaying) return;
    const delta =
      this.lastTimestamp === null ? 0 : Math.min(this.maxTickSeconds, (timestampMs - this.lastTimestamp) / 1000);
    this.lastTimestamp = timestampMs;

    const duration = this.getDuration();
    let next = this.time + delta * this.state.speed;
    if (this.state.speed > 0 && next >= duration) {
      if (!this.getLoop() || duration <= 0) {
        this.setTime(duration);
        this.pause();
        return;
      }
      next -= duration;
    } else if (this.state.speed < 0 && next <= 0) {
      if (!this.getLoop() || duration <= 0) {
        this.setTime(0);
        this.pause();
        return;
      }
      next += duration;
    }
    this.setTime(next);
    this.frameId = this.scheduler.requestFrame(this.tick);
  };

  private setTime(time: number): void {
    this.time = time;
    for (const listener of this.timeListeners) listener(time);
  }

  private setState(next: PlaybackState): void {
    if (next.isPlaying === this.state.isPlaying && next.speed === this.state.speed) return;
    this.state = next;
    for (const listener of this.stateListeners) listener();
  }

  private settle(): void {
    for (const listener of this.settleListeners) listener(this.time);
  }
}
