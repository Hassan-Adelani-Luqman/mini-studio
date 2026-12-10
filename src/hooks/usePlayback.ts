import { useEffect, useSyncExternalStore, type RefObject } from 'react';
import type { PlaybackState } from '../engine/playbackController';
import { playback } from '../engine/runtime';

/** Play state and shuttle speed. Re-renders only on play / pause / speed changes, never per frame. */
export function usePlaybackState(): PlaybackState {
  return useSyncExternalStore(playback.subscribe, playback.getState, playback.getState);
}

/**
 * Writes `format(time)` into an element's textContent on every playhead change, bypassing React.
 * This is how timecodes stay live at 60fps without re-rendering.
 */
export function usePlayheadText(
  ref: RefObject<HTMLElement | null>,
  format: (time: number) => string,
): void {
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let last = '';
    const write = (time: number) => {
      const text = format(time);
      if (text !== last) {
        element.textContent = text;
        last = text;
      }
    };
    write(playback.getTime());
    return playback.subscribeTime(write);
  }, [ref, format]);
}
