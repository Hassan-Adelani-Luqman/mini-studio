/**
 * Pointer drag tracking for timeline gestures, the before/after divider and sliders.
 *
 * Listens on the window rather than the pressed element: a dragged clip can be moved in the DOM
 * mid-drag (React reorders clips when they swap), and moving a node silently releases pointer
 * capture. Capture is still requested so the drag keeps receiving events outside the window.
 * The drag ends on release, pointer cancel, window blur or Escape (the last three report
 * `cancelled`, so the caller can roll back).
 */
import type { PointerEvent as ReactPointerEvent } from 'react';

export interface DragMove {
  clientX: number;
  clientY: number;
  dx: number;
  dy: number;
  event: PointerEvent;
}

export interface DragCallbacks {
  onMove?: (move: DragMove) => void;
  onEnd?: (result: { moved: boolean; cancelled: boolean }) => void;
  /** Pixels the pointer must travel before the first onMove (default 3; 0 = immediate). */
  threshold?: number;
}

export function trackPointerDrag(event: ReactPointerEvent<Element>, callbacks: DragCallbacks): void {
  const target = event.currentTarget;
  const { pointerId } = event;
  const startX = event.clientX;
  const startY = event.clientY;
  const threshold = callbacks.threshold ?? 3;
  let moved = false;
  let finished = false;

  try {
    target.setPointerCapture(pointerId);
  } catch {
    // Synthetic or already-released pointer: window listeners still track the drag.
  }

  const onMove = (moveEvent: PointerEvent) => {
    if (moveEvent.pointerId !== pointerId) return;
    const dx = moveEvent.clientX - startX;
    const dy = moveEvent.clientY - startY;
    if (!moved && Math.hypot(dx, dy) < threshold) return;
    moved = true;
    callbacks.onMove?.({ clientX: moveEvent.clientX, clientY: moveEvent.clientY, dx, dy, event: moveEvent });
  };
  const onUp = (upEvent: PointerEvent) => {
    if (upEvent.pointerId === pointerId) finish(false);
  };
  const onCancel = (cancelEvent: PointerEvent) => {
    if (cancelEvent.pointerId === pointerId) finish(true);
  };
  const onBlur = () => finish(true);
  const onKey = (keyEvent: KeyboardEvent) => {
    if (keyEvent.key !== 'Escape') return;
    keyEvent.preventDefault();
    keyEvent.stopPropagation();
    finish(true);
  };

  function finish(cancelled: boolean): void {
    if (finished) return;
    finished = true;
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('keydown', onKey, true);
    if (target.isConnected && target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
    callbacks.onEnd?.({ moved, cancelled });
  }

  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onCancel, true);
  window.addEventListener('blur', onBlur);
  window.addEventListener('keydown', onKey, true);
}
