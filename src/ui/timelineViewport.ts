/**
 * Lets non-timeline code (toolbar, keyboard shortcuts, command palette) fit the timeline to its
 * visible width, which only the mounted TimelinePanel can measure.
 */
let fitHandler: (() => void) | null = null;

export function registerTimelineFit(handler: () => void): () => void {
  fitHandler = handler;
  return () => {
    if (fitHandler === handler) fitHandler = null;
  };
}

export function fitTimelineToView(): void {
  fitHandler?.();
}
