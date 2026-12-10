/** Fixed timeline geometry (pixels) shared by the panel and its items. */
export const TRACK_HEADER_WIDTH = 112;
export const RULER_HEIGHT = 24;
export const OVERLAY_LANE_HEIGHT = 28;
export const OVERLAY_TRACK_PADDING = 6;
export const VIDEO_TRACK_HEIGHT = 76;
/** Empty seconds after the last item, so clips can be dragged past the end. */
export const TIMELINE_TAIL_SECONDS = 8;
/** Edge zone (pixels) that starts auto-scrolling during a drag. */
export const AUTOSCROLL_EDGE = 36;

export function overlayTrackHeight(laneCount: number): number {
  return laneCount * OVERLAY_LANE_HEIGHT + OVERLAY_TRACK_PADDING * 2;
}
