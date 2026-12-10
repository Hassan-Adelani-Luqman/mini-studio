import { memo, type PointerEvent as ReactPointerEvent, type Ref } from 'react';
import { computeRulerTicks, formatRulerLabel } from '../../utils/rulerTicks';
import { RULER_HEIGHT } from './timelineLayout';

interface TimeRulerProps {
  width: number;
  pxPerSecond: number;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  playheadCapRef: Ref<HTMLDivElement>;
}

/** Second markers adapting to zoom, plus the playhead's scrubber cap. Click or drag to scrub. */
export const TimeRuler = memo(function TimeRuler({
  width,
  pxPerSecond,
  onPointerDown,
  playheadCapRef,
}: TimeRulerProps) {
  const { ticks } = computeRulerTicks(pxPerSecond, width / pxPerSecond);

  return (
    <div
      role="slider"
      aria-label="Timeline ruler. Click or drag to move the playhead."
      aria-valuemin={0}
      aria-valuemax={Math.round(width / pxPerSecond)}
      tabIndex={-1}
      onPointerDown={onPointerDown}
      className="relative shrink-0 cursor-ew-resize border-b border-line bg-panel"
      style={{ width, height: RULER_HEIGHT }}
    >
      <svg width={width} height={RULER_HEIGHT} className="absolute inset-0" aria-hidden="true">
        {ticks.map((tick) => {
          const x = Math.round(tick.time * pxPerSecond) + 0.5;
          return (
            <line
              key={tick.time}
              x1={x}
              x2={x}
              y1={tick.major ? RULER_HEIGHT - 10 : RULER_HEIGHT - 5}
              y2={RULER_HEIGHT}
              stroke={tick.major ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.12)'}
              strokeWidth={1}
            />
          );
        })}
      </svg>
      {ticks
        .filter((tick) => tick.major)
        .map((tick) => (
          <span
            key={tick.time}
            className="timecode pointer-events-none absolute top-1 pl-2 text-[10px] leading-none text-ink-subtle"
            style={{ left: Math.round(tick.time * pxPerSecond) }}
          >
            {formatRulerLabel(tick.time)}
          </span>
        ))}
      <div
        ref={playheadCapRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 will-change-transform"
      >
        <div className="absolute top-0 -left-[6px] h-[9px] w-[13px] rounded-b-[3px] bg-playhead [clip-path:polygon(0_0,100%_0,100%_55%,50%_100%,0_55%)]" />
        <div className="absolute top-0 -left-[0.75px] h-6 w-[1.5px] bg-playhead" />
      </div>
    </div>
  );
});
