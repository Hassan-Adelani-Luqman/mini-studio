import { beforeEach, describe, expect, it } from 'vitest';
import { PlaybackController, type FrameScheduler } from '../engine/playbackController';

/** Manually driven animation frames: `frame(ms)` advances the clock and runs queued callbacks. */
function createFakeScheduler() {
  const queue = new Map<number, (timestampMs: number) => void>();
  let nextId = 1;
  let now = 1000;
  const scheduler: FrameScheduler = {
    requestFrame: (callback) => {
      const id = nextId;
      nextId += 1;
      queue.set(id, callback);
      return id;
    },
    cancelFrame: (id) => {
      queue.delete(id);
    },
  };
  return {
    scheduler,
    frame(ms = 1000 / 60) {
      now += ms;
      const callbacks = [...queue.values()];
      queue.clear();
      for (const callback of callbacks) callback(now);
    },
    /** Runs `seconds` worth of 60fps frames. */
    run(seconds: number) {
      for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += 1 / 60) this.frame();
    },
    pending: () => queue.size,
  };
}

let fake: ReturnType<typeof createFakeScheduler>;
let duration: number;
let loop: boolean;
let controller: PlaybackController;

beforeEach(() => {
  fake = createFakeScheduler();
  duration = 10;
  loop = false;
  controller = new PlaybackController({
    getDuration: () => duration,
    getLoop: () => loop,
    scheduler: fake.scheduler,
  });
});

describe('play and pause', () => {
  it('advances by real elapsed time once playing', () => {
    controller.play();
    fake.frame(); // first frame only sets the reference timestamp
    fake.run(1);
    expect(controller.getTime()).toBeCloseTo(1, 2);
    controller.pause();
    fake.run(1);
    expect(controller.getTime()).toBeCloseTo(1, 2);
    expect(fake.pending()).toBe(0);
  });

  it('notifies state subscribers on changes only, and time subscribers every frame', () => {
    let stateCalls = 0;
    let timeCalls = 0;
    controller.subscribe(() => {
      stateCalls += 1;
    });
    controller.subscribeTime(() => {
      timeCalls += 1;
    });
    controller.play();
    fake.run(0.5);
    controller.pause();
    expect(stateCalls).toBe(2);
    expect(timeCalls).toBeGreaterThanOrEqual(29);
  });

  it('keeps a stable state object between changes', () => {
    const before = controller.getState();
    controller.seek(3);
    expect(controller.getState()).toBe(before);
    controller.play();
    expect(controller.getState()).not.toBe(before);
  });

  it('stops at the end, and Play from the end restarts at zero', () => {
    controller.seek(9.5);
    controller.play();
    fake.frame();
    fake.run(1);
    expect(controller.getTime()).toBe(10);
    expect(controller.getState().isPlaying).toBe(false);
    controller.play();
    expect(controller.getTime()).toBe(0);
  });

  it('wraps around when looping', () => {
    loop = true;
    controller.seek(9.5);
    controller.play();
    fake.frame();
    fake.run(1);
    expect(controller.getState().isPlaying).toBe(true);
    expect(controller.getTime()).toBeCloseTo(0.5, 1);
  });

  it('caps a single tick so a background tab does not jump ahead', () => {
    controller.play();
    fake.frame();
    fake.frame(5000);
    expect(controller.getTime()).toBeCloseTo(0.1, 6);
  });

  it('can lift the cap so playback stays locked to real time (export)', () => {
    controller.setMaxTickSeconds(Number.POSITIVE_INFINITY);
    controller.play();
    fake.frame();
    fake.frame(500);
    expect(controller.getTime()).toBeCloseTo(0.5, 6);
    controller.setMaxTickSeconds(null);
    fake.frame(500);
    expect(controller.getTime()).toBeCloseTo(0.6, 6);
  });

  it('does nothing on an empty timeline', () => {
    duration = 0;
    controller.play();
    expect(controller.getState().isPlaying).toBe(false);
    expect(fake.pending()).toBe(0);
  });
});

describe('J / K / L shuttle', () => {
  it('L steps forward through 1x, 2x, 4x and stays at 4x', () => {
    const speeds = [1, 2, 3, 4].map(() => {
      controller.shuttleForward();
      return controller.getState().speed;
    });
    expect(speeds).toEqual([1, 2, 4, 4]);
  });

  it('J reverses immediately, then speeds up', () => {
    controller.seek(5);
    controller.shuttleForward();
    controller.shuttleForward();
    controller.shuttleReverse();
    expect(controller.getState().speed).toBe(-1);
    controller.shuttleReverse();
    controller.shuttleReverse();
    expect(controller.getState().speed).toBe(-4);
  });

  it('plays backwards at the shuttle rate and stops at zero', () => {
    controller.seek(3);
    controller.shuttleReverse();
    controller.shuttleReverse();
    fake.frame();
    fake.run(1);
    expect(controller.getTime()).toBeCloseTo(1, 1);
    fake.run(1);
    expect(controller.getTime()).toBe(0);
    expect(controller.getState().isPlaying).toBe(false);
  });

  it('reverse from zero only starts when looping, from the end', () => {
    controller.shuttleReverse();
    expect(controller.getState().isPlaying).toBe(false);
    loop = true;
    controller.shuttleReverse();
    expect(controller.getState()).toEqual({ isPlaying: true, speed: -1 });
    expect(controller.getTime()).toBe(10);
  });

  it('K pauses and resets the speed', () => {
    controller.shuttleForward();
    controller.shuttleForward();
    controller.shuttlePause();
    expect(controller.getState()).toEqual({ isPlaying: false, speed: 1 });
  });
});

describe('seeking and stepping', () => {
  it('clamps seeks to the programme', () => {
    controller.seek(-4);
    expect(controller.getTime()).toBe(0);
    controller.seek(40);
    expect(controller.getTime()).toBe(10);
  });

  it('steps exactly one frame on the 30fps grid, pausing first', () => {
    controller.seek(1.01);
    controller.play();
    controller.stepFrames(1);
    expect(controller.getState().isPlaying).toBe(false);
    expect(controller.getTime()).toBeCloseTo(31 / 30, 9);
    controller.stepFrames(-2);
    expect(controller.getTime()).toBeCloseTo(29 / 30, 9);
    controller.seek(0);
    controller.stepFrames(-1);
    expect(controller.getTime()).toBe(0);
  });

  it('reports when the playhead settles, not on every scrub move', () => {
    const settled: number[] = [];
    controller.onSettle((time) => settled.push(time));
    controller.seek(2);
    controller.seek(3);
    controller.commitScrub();
    controller.stepFrames(30);
    controller.jumpToStart();
    expect(settled).toEqual([3, 4, 0]);
  });

  it('pulls the playhead back when the programme gets shorter', () => {
    controller.seek(9);
    duration = 6;
    controller.clampToDuration();
    expect(controller.getTime()).toBe(6);
  });
});
