import { ArrowLeft, ArrowRight, Blend, Trash } from 'lucide-react';
import { TRANSITIONS } from '../../data/transitionCatalog';
import { useStudioStore } from '../../store/useStudioStore';
import type { ClipTransition, TimelineClip } from '../../types/studio';
import { formatSeconds } from '../../utils/timecode';
import {
  TRANSITION_MAX_CLIP_RATIO,
  TRANSITION_MAX_DURATION,
  TRANSITION_MIN_DURATION,
  findAdjacentSeams,
} from '../../utils/timelineMath';
import { EmptyState, PanelButton, PanelSection } from '../ui/PanelParts';
import { StudioSlider } from '../ui/StudioSlider';

/** Transitions inspector (PROJECT_SPEC FR-4.2): pick a type, set a clamped duration, or remove. */
export function TransitionsPanel() {
  const selection = useStudioStore((state) => state.selection);
  const transition = useStudioStore((state) =>
    state.selection.type === 'transition'
      ? state.doc.transitions.find((item) => item.id === state.selection.id)
      : undefined,
  );
  const clips = useStudioStore((state) => state.doc.clips);

  if (selection.type === 'transition' && transition) {
    const from = clips.find((clip) => clip.id === transition.fromClipId);
    const to = clips.find((clip) => clip.id === transition.toClipId);
    if (from && to) return <TransitionEditor transition={transition} from={from} to={to} />;
  }
  return <CutList clips={clips} />;
}

function CutList({ clips }: { clips: readonly TimelineClip[] }) {
  const transitions = useStudioStore((state) => state.doc.transitions);
  const select = useStudioStore((state) => state.select);
  const setSeamTransition = useStudioStore((state) => state.setSeamTransition);
  const seams = findAdjacentSeams(clips);
  const nameOf = (id: string) => clips.find((clip) => clip.id === id)?.name ?? 'Clip';

  if (seams.length === 0) {
    return (
      <EmptyState icon={<Blend size={18} strokeWidth={1.5} />} title="No cuts yet">
        Place two clips edge to edge on the video track to add a transition between them.
      </EmptyState>
    );
  }

  return (
    <PanelSection title="Cuts in your timeline">
      <p className="mb-3 text-2xs leading-relaxed text-ink-faint">
        Pick a cut to edit its transition, or use the badge on the seam in the timeline.
      </p>
      <ul className="space-y-1.5">
        {seams.map((seam) => {
          const existing = transitions.find(
            (item) => item.fromClipId === seam.fromClipId && item.toClipId === seam.toClipId,
          );
          const label = existing ? (TRANSITIONS.find((info) => info.type === existing.type)?.label ?? '') : 'Hard cut';
          return (
            <li key={`${seam.fromClipId}>${seam.toClipId}`}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() =>
                  existing
                    ? select({ type: 'transition', id: existing.id })
                    : setSeamTransition(seam.fromClipId, seam.toClipId, 'cross-dissolve')
                }
                className="flex w-full items-center gap-2 rounded-md bg-elevated px-3 py-2 text-left text-xs ring-1 ring-line hover:ring-line-strong"
              >
                <span className="truncate text-ink">{nameOf(seam.fromClipId)}</span>
                <ArrowRight size={12} className="shrink-0 text-ink-faint" />
                <span className="truncate text-ink">{nameOf(seam.toClipId)}</span>
                <span className={`ml-auto shrink-0 text-2xs ${existing ? 'text-accent-indigo' : 'text-ink-faint'}`}>
                  {existing ? `${label} · ${formatSeconds(existing.duration)}` : 'Add'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </PanelSection>
  );
}

function TransitionEditor({
  transition,
  from,
  to,
}: {
  transition: ClipTransition;
  from: TimelineClip;
  to: TimelineClip;
}) {
  const setTransitionType = useStudioStore((state) => state.setTransitionType);
  const setTransitionDuration = useStudioStore((state) => state.setTransitionDuration);
  const removeTransition = useStudioStore((state) => state.removeTransition);
  const clearSelection = useStudioStore((state) => state.clearSelection);
  const maxDuration = Math.max(
    TRANSITION_MIN_DURATION,
    Math.min(TRANSITION_MAX_DURATION, Math.min(from.duration, to.duration) * TRANSITION_MAX_CLIP_RATIO),
  );
  const limited = maxDuration < TRANSITION_MAX_DURATION - 1e-3;

  return (
    <div>
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <button
          type="button"
          aria-label="Back to all cuts"
          onMouseDown={(event) => event.preventDefault()}
          onClick={clearSelection}
          className="grid size-6 place-items-center rounded-md text-ink-subtle hover:bg-elevated hover:text-ink"
        >
          <ArrowLeft size={14} />
        </button>
        <span className="truncate text-sm font-medium text-ink">{from.name}</span>
        <ArrowRight size={12} className="shrink-0 text-ink-faint" />
        <span className="truncate text-sm font-medium text-ink">{to.name}</span>
      </div>

      <PanelSection title="Transition">
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Transition type">
          {TRANSITIONS.map((info) => {
            const active = transition.type === info.type;
            return (
              <button
                key={info.type}
                type="button"
                aria-pressed={active}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setTransitionType(transition.id, info.type)}
                className={`group overflow-hidden rounded-lg bg-elevated text-left ${
                  active ? 'ring-2 ring-ink' : 'ring-1 ring-line hover:ring-line-strong'
                }`}
              >
                <span className={`tx-preview tx-${info.type} block aspect-video w-full`} aria-hidden="true">
                  <span className="tx-a" />
                  <span className="tx-b" />
                  <span className="tx-dip" />
                </span>
                <span className="block px-2 pt-1.5 text-xs font-medium text-ink">{info.label}</span>
                <span className="block px-2 pb-1.5 text-[10px] leading-snug text-ink-faint">{info.description}</span>
              </button>
            );
          })}
        </div>
      </PanelSection>

      <PanelSection>
        <StudioSlider
          label="Duration"
          value={Math.min(transition.duration, maxDuration)}
          min={TRANSITION_MIN_DURATION}
          max={maxDuration}
          step={0.05}
          format={(value) => `${value.toFixed(2)}s`}
          historyKey={`transition:${transition.id}:duration`}
          disabled={transition.type === 'none'}
          hint={
            transition.type === 'none'
              ? 'A hard cut has no duration.'
              : limited
                ? `Up to ${maxDuration.toFixed(2)}s: 45% of the shorter clip.`
                : undefined
          }
          onChange={(value, options) => setTransitionDuration(transition.id, value, options)}
        />
      </PanelSection>

      <PanelSection>
        <PanelButton tone="danger" icon={<Trash size={13} />} onClick={() => removeTransition(transition.id)}>
          Remove Transition
        </PanelButton>
      </PanelSection>
    </div>
  );
}
