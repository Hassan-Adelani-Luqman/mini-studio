import { Captions, PanelBottom, Tag, Type } from 'lucide-react';
import { memo, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { OverlayElement, OverlayTemplateType } from '../../types/studio';
import { formatSeconds } from '../../utils/timecode';
import type { ClipZone } from './TimelineClipItem';
import { TrimHandle } from './TimelineClipItem';
import { OVERLAY_LANE_HEIGHT, OVERLAY_TRACK_PADDING } from './timelineLayout';

const TEMPLATE_ICON: Record<OverlayTemplateType, ReactNode> = {
  'lower-third': <PanelBottom size={12} strokeWidth={1.75} />,
  'title-card': <Type size={12} strokeWidth={1.75} />,
  'callout-badge': <Tag size={12} strokeWidth={1.75} />,
  'caption-bar': <Captions size={12} strokeWidth={1.75} />,
};

interface TimelineOverlayItemProps {
  overlay: OverlayElement;
  lane: number;
  selected: boolean;
  pxPerSecond: number;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>, overlay: OverlayElement, zone: ClipZone) => void;
  onActivate: (overlayId: string) => void;
}

/** An overlay element pill on the Elements track; overlapping elements stack in lanes. */
export const TimelineOverlayItem = memo(function TimelineOverlayItem({
  overlay,
  lane,
  selected,
  pxPerSecond,
  onPointerDown,
  onActivate,
}: TimelineOverlayItemProps) {
  const width = Math.max(2, overlay.duration * pxPerSecond);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Element ${overlay.title}, ${formatSeconds(overlay.duration)}`}
      aria-pressed={selected}
      data-overlay-id={overlay.id}
      onPointerDown={(event) => onPointerDown(event, overlay, 'body')}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onActivate(overlay.id);
      }}
      className={`group/overlay absolute flex cursor-grab items-center gap-1.5 overflow-hidden rounded-[5px] border px-2 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-overlay-selected active:cursor-grabbing ${
        selected
          ? 'z-[2] border-overlay-selected bg-overlay-hover text-ink shadow-[0_0_0_1px_#10b981]'
          : 'border-overlay-selected/25 bg-overlay text-ink-muted hover:bg-overlay-hover hover:text-ink'
      }`}
      style={{
        left: overlay.startTime * pxPerSecond,
        width,
        top: OVERLAY_TRACK_PADDING + lane * OVERLAY_LANE_HEIGHT + 1,
        height: OVERLAY_LANE_HEIGHT - 4,
      }}
    >
      {width > 22 ? (
        <span className="shrink-0 text-overlay-selected" aria-hidden="true">
          {TEMPLATE_ICON[overlay.template]}
        </span>
      ) : null}
      {width > 48 ? <span className="pointer-events-none truncate font-medium">{overlay.title}</span> : null}
      {width > 16 ? (
        <>
          <TrimHandle side="start" onPointerDown={(event) => onPointerDown(event, overlay, 'start')} />
          <TrimHandle side="end" onPointerDown={(event) => onPointerDown(event, overlay, 'end')} />
        </>
      ) : null}
    </div>
  );
});
