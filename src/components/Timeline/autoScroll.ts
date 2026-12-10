import { clamp } from '../../utils/math';
import { AUTOSCROLL_EDGE, TRACK_HEADER_WIDTH } from './timelineLayout';

/**
 * Scrolls the timeline while a drag holds the pointer near its left or right edge, faster the
 * closer it gets, and calls `onScroll` so the drag can recompute under the moved content.
 */
export function createAutoScroller(getScroller: () => HTMLElement | null, onScroll: () => void) {
  let frame: number | null = null;
  let pointerX = 0;

  const step = () => {
    frame = null;
    const scroller = getScroller();
    if (!scroller) return;
    const rect = scroller.getBoundingClientRect();
    const left = rect.left + TRACK_HEADER_WIDTH + AUTOSCROLL_EDGE;
    const right = rect.right - AUTOSCROLL_EDGE;
    const speed =
      pointerX < left ? -(left - pointerX) / 3 : pointerX > right ? (pointerX - right) / 3 : 0;
    if (speed === 0) return;
    const before = scroller.scrollLeft;
    scroller.scrollLeft = before + clamp(Math.round(speed) || Math.sign(speed), -28, 28);
    if (scroller.scrollLeft !== before) onScroll();
    frame = window.requestAnimationFrame(step);
  };

  return {
    update(clientX: number) {
      pointerX = clientX;
      if (frame === null) frame = window.requestAnimationFrame(step);
    },
    stop() {
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = null;
    },
  };
}
