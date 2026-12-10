import { ArrowLeft, Blend, Moon, Plus, SeparatorVertical, Sun, ZoomIn } from 'lucide-react';
import { memo, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { ClipTransition, MediaAsset, TimelineClip, TransitionType } from '../../types/studio';
import { formatSeconds } from '../../utils/timecode';
import type { Seam } from '../../utils/timelineMath';
import { TRANSITION_LABEL } from '../../data/transitionCatalog';
import { getAssetThumbnail } from '../../engine/thumbnails';

export type ClipZone = 'body' | 'start' | 'end';

interface TimelineClipItemProps {
  clip: TimelineClip;
  asset: MediaAsset | undefined;
  selected: boolean;
  pxPerSecond: number;
  /** Short grade label for the badge, null for an ungraded clip. */
  gradeLabel: string | null;
  razor: boolean;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>, clip: TimelineClip, zone: ClipZone) => void;
  onActivate: (clipId: string) => void;
}

/** A clip block on the video track. Display only: gestures are handled by the TimelinePanel. */
export const TimelineClipItem = memo(function TimelineClipItem({
  clip,
  asset,
  selected,
  pxPerSecond,
  gradeLabel,
  razor,
  onPointerDown,
  onActivate,
}: TimelineClipItemProps) {
  const left = clip.startTime * pxPerSecond;
  const width = Math.max(2, clip.duration * pxPerSecond);
  const thumbnail = asset ? getAssetThumbnail(asset) : null;
  const accent = asset?.accentColor ?? '#64748b';
  const roomy = width > 72;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Clip ${clip.name}, ${formatSeconds(clip.duration)}${gradeLabel ? `, graded ${gradeLabel}` : ''}`}
      aria-pressed={selected}
      data-clip-id={clip.id}
      onPointerDown={(event) => onPointerDown(event, clip, 'body')}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onActivate(clip.id);
      }}
      className={`group/clip absolute top-1.5 bottom-1.5 overflow-hidden rounded-[5px] border outline-none focus-visible:ring-2 focus-visible:ring-accent-indigo ${
        selected
          ? 'z-[2] border-clip-selected bg-clip-hover shadow-[0_0_0_1px_#4f46e5,0_6px_18px_-6px_rgba(79,70,229,0.55)]'
          : 'border-white/[0.07] bg-clip hover:bg-clip-hover'
      } ${razor ? 'cursor-[crosshair]' : 'cursor-grab active:cursor-grabbing'}`}
      style={{ left, width }}
    >
      {thumbnail ? (
        <div
          aria-hidden="true"
          className="absolute inset-0 opacity-45"
          style={{
            backgroundImage: `url(${thumbnail})`,
            backgroundSize: 'auto 100%',
            backgroundRepeat: 'repeat-x',
          }}
        />
      ) : null}
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-b from-[#12141f]/30 via-[#12141f]/55 to-[#12141f]/90" />
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px]" style={{ backgroundColor: accent }} />

      {width > 28 ? (
        <div className="pointer-events-none relative flex h-full flex-col justify-end gap-1 px-2 pb-1.5">
          <span className="truncate text-xs font-medium text-ink">{clip.name}</span>
          {roomy ? (
            <div className="flex min-w-0 items-center gap-1.5">
              {gradeLabel ? (
                <span className="flex min-w-0 items-center gap-1 truncate rounded-full bg-black/45 px-1.5 py-px text-[10px] text-ink-muted ring-1 ring-white/10">
                  <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: accent }} />
                  <span className="truncate">{gradeLabel}</span>
                </span>
              ) : null}
              <span className="timecode ml-auto shrink-0 text-[10px] text-ink-faint">{formatSeconds(clip.duration)}</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {!razor && width > 16 ? (
        <>
          <TrimHandle side="start" onPointerDown={(event) => onPointerDown(event, clip, 'start')} />
          <TrimHandle side="end" onPointerDown={(event) => onPointerDown(event, clip, 'end')} />
        </>
      ) : null}
    </div>
  );
});

export function TrimHandle({
  side,
  onPointerDown,
}: {
  side: 'start' | 'end';
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
}) {
  return (
    <div
      aria-hidden="true"
      onPointerDown={(event) => {
        event.stopPropagation();
        onPointerDown(event);
      }}
      className={`absolute inset-y-0 z-[1] flex w-2 cursor-ew-resize items-center justify-center opacity-0 transition-opacity group-hover/clip:opacity-100 group-hover/overlay:opacity-100 ${
        side === 'start' ? 'left-0' : 'right-0'
      }`}
    >
      <span className="h-1/2 max-h-6 w-[3px] rounded-full bg-white/70" />
    </div>
  );
}

const TRANSITION_ICON: Record<Exclude<TransitionType, 'none'>, ReactNode> = {
  'cross-dissolve': <Blend size={11} strokeWidth={2} />,
  'dip-to-black': <Moon size={11} strokeWidth={2} />,
  'dip-to-white': <Sun size={11} strokeWidth={2} />,
  'wipe-left': <ArrowLeft size={11} strokeWidth={2} />,
  'zoom-blur': <ZoomIn size={11} strokeWidth={2} />,
};


interface TransitionSeamProps {
  seam: Seam;
  transition: ClipTransition | undefined;
  selected: boolean;
  pxPerSecond: number;
  fromName: string;
  toName: string;
  onActivate: (seam: Seam) => void;
}

/**
 * The seam between two touching clips: a striped band showing an active transition's length and
 * a badge on the cut. The badge adds a transition (+) or opens the existing one; the band itself
 * ignores the pointer so the clip edges beneath it can still be trimmed.
 */
export const TransitionSeam = memo(function TransitionSeam({
  seam,
  transition,
  selected,
  pxPerSecond,
  fromName,
  toName,
  onActivate,
}: TransitionSeamProps) {
  const x = seam.time * pxPerSecond;
  const active = transition && transition.type !== 'none' ? transition : null;
  const label = transition
    ? `${TRANSITION_LABEL[transition.type]} between ${fromName} and ${toName}${active ? `, ${formatSeconds(active.duration)}` : ''}. Edit transition.`
    : `Add a transition between ${fromName} and ${toName}`;

  return (
    <>
      {active ? (
        // Visual only: clip edges under the band stay trimmable; the badge selects the transition.
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute top-1.5 bottom-1.5 z-[3] rounded-[4px] bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.14)_0_3px,transparent_3px_7px)] ring-1 ${
            selected ? 'bg-accent-indigo/25 ring-accent-indigo' : 'bg-white/5 ring-white/25'
          }`}
          style={{ left: x - (active.duration * pxPerSecond) / 2, width: active.duration * pxPerSecond }}
        />
      ) : null}
      <button
        type="button"
        aria-label={label}
        aria-pressed={selected}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onActivate(seam)}
        className={`absolute top-1/2 z-[4] grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full shadow-elevated transition-transform hover:scale-110 ${
          selected
            ? 'bg-accent-indigo text-white'
            : active
              ? 'bg-ink text-app'
              : 'bg-elevated text-ink-muted ring-1 ring-line-strong hover:text-ink'
        }`}
        style={{ left: x }}
      >
        {active ? TRANSITION_ICON[active.type as Exclude<TransitionType, 'none'>] : transition ? <SeparatorVertical size={11} strokeWidth={2} /> : <Plus size={12} strokeWidth={2.25} />}
      </button>
    </>
  );
});
