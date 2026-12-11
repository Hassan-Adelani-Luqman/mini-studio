import { Crosshair, Plus, Trash } from 'lucide-react';
import type { DragEvent } from 'react';
import { ELEMENT_TEMPLATES, OVERLAY_FADE_MAX, OVERLAY_POSITIONS, OVERLAY_SCALE_MAX, OVERLAY_SCALE_MIN } from '../../data/elementTemplates';
import { playback } from '../../engine/runtime';
import { useStudioStore } from '../../store/useStudioStore';
import type { OverlayElement, OverlayPosition, OverlayTemplateType } from '../../types/studio';
import { ELEMENT_DRAG_TYPE } from '../../ui/dragTypes';
import { formatSeconds, formatTimecode } from '../../utils/timecode';
import { PanelButton, PanelSection } from '../ui/PanelParts';
import { StudioSlider } from '../ui/StudioSlider';

const ACCENT_SWATCHES = ['#6366F1', '#38BDF8', '#10B981', '#F59E0B', '#F43F5E', '#F4F4F6'] as const;
const HAS_SUBTITLE: ReadonlySet<OverlayTemplateType> = new Set(['lower-third', 'title-card']);

/** Elements library + inspector (PROJECT_SPEC FR-5.2). */
export function ElementsPanel() {
  const overlay = useStudioStore((state) =>
    state.selection.type === 'overlay'
      ? state.doc.overlays.find((item) => item.id === state.selection.id)
      : undefined,
  );
  return (
    <div>
      {overlay ? <ElementInspector overlay={overlay} /> : null}
      <ElementLibrary heading={overlay ? 'Add another element' : 'Elements library'} />
    </div>
  );
}

function ElementLibrary({ heading }: { heading: string }) {
  const addOverlay = useStudioStore((state) => state.addOverlay);
  return (
    <PanelSection title={heading}>
      <p className="mb-3 text-2xs leading-relaxed text-ink-faint">
        Click to add at the playhead, or drag onto the Elements track.
      </p>
      <div className="grid grid-cols-2 gap-2">
        {ELEMENT_TEMPLATES.map((template) => (
          <button
            key={template.type}
            type="button"
            draggable
            aria-label={`Add ${template.label} at the playhead`}
            onMouseDown={(event) => event.preventDefault()}
            onDragStart={(event: DragEvent<HTMLButtonElement>) => {
              event.dataTransfer.setData(ELEMENT_DRAG_TYPE, template.type);
              event.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={() => {
              const start = playback.getTime();
              addOverlay(template.type, start);
              // Show what was just added: park the playhead where its fade-in has finished.
              if (!playback.getState().isPlaying) {
                playback.seek(start + Math.min(template.defaults.fadeIn, template.defaults.duration / 2), {
                  settle: true,
                });
              }
            }}
            className="group overflow-hidden rounded-lg bg-elevated text-left ring-1 ring-line hover:ring-line-strong active:cursor-grabbing"
          >
            <span className="relative block aspect-video w-full overflow-hidden bg-gradient-to-br from-[#1d1b3a] via-[#141327] to-[#0b0b12]">
              <TemplateMock type={template.type} />
              <span className="absolute inset-0 grid place-items-center bg-black/55 opacity-0 transition-opacity group-hover:opacity-100">
                <span className="flex items-center gap-1 rounded-full bg-ink px-2 py-0.5 text-[10px] font-semibold text-app">
                  <Plus size={11} strokeWidth={2.5} /> Add
                </span>
              </span>
            </span>
            <span className="block px-2 pt-1.5 text-xs font-medium text-ink">{template.label}</span>
            <span className="block px-2 pb-1.5 text-[10px] leading-snug text-ink-faint">{template.description}</span>
          </button>
        ))}
      </div>
    </PanelSection>
  );
}

/** Tiny CSS mock-ups of each template for the library cards. */
function TemplateMock({ type }: { type: OverlayTemplateType }) {
  switch (type) {
    case 'lower-third':
      return (
        <span className="absolute bottom-[14%] left-[8%] flex h-[26%] w-[52%] overflow-hidden rounded-[2px] bg-black/70">
          <span className="w-[5%] bg-accent-indigo" />
          <span className="flex flex-1 flex-col justify-center gap-[3px] px-[6%]">
            <span className="h-[5px] w-4/5 rounded-full bg-white" />
            <span className="h-[3px] w-1/2 rounded-full bg-white/60" />
          </span>
        </span>
      );
    case 'title-card':
      return (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-[4px]">
          <span className="h-[8px] w-[46%] rounded-full bg-white" />
          <span className="h-[2px] w-[10%] bg-white/80" />
          <span className="h-[3px] w-[30%] rounded-full bg-white/60" />
        </span>
      );
    case 'callout-badge':
      return (
        <span className="absolute top-[12%] right-[8%] flex items-center gap-[3px] rounded-full bg-black/75 px-[6px] py-[3px] ring-1 ring-white/15">
          <span className="size-[5px] rounded-full bg-overlay-selected shadow-[0_0_6px_#10b981]" />
          <span className="h-[3px] w-[26px] rounded-full bg-white/80" />
        </span>
      );
    case 'caption-bar':
      return (
        <span className="absolute bottom-[12%] left-1/2 flex -translate-x-1/2 items-center gap-[3px] rounded-[4px] bg-black/75 px-[6px] py-[4px]">
          <span className="h-[3px] w-[18px] rounded-full bg-white" />
          <span className="h-[3px] w-[12px] rounded-full bg-accent-cyan" />
          <span className="h-[3px] w-[16px] rounded-full bg-white/45" />
        </span>
      );
  }
}

const POSITION_SPOT: Record<OverlayPosition, string> = {
  'top-left': 'top-[14%] left-[10%]',
  'top-right': 'top-[14%] right-[10%]',
  center: 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2',
  'bottom-left': 'bottom-[14%] left-[10%]',
  'bottom-center': 'bottom-[14%] left-1/2 -translate-x-1/2',
};

function ElementInspector({ overlay }: { overlay: OverlayElement }) {
  const updateOverlay = useStudioStore((state) => state.updateOverlay);
  const deleteSelection = useStudioStore((state) => state.deleteSelection);
  const template = ELEMENT_TEMPLATES.find((item) => item.type === overlay.template);
  const textKey = (field: string) => ({ mergeKey: `overlay:${overlay.id}:${field}` });
  const fieldClass =
    'h-8 w-full rounded-md bg-app px-2.5 text-xs text-ink ring-1 ring-line outline-none placeholder:text-ink-faint focus:ring-accent-indigo';

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: overlay.accentColor }} />
        <span className="truncate text-sm font-medium text-ink">{template?.label ?? 'Element'}</span>
        <span className="timecode ml-auto shrink-0 text-2xs text-ink-faint">
          {formatTimecode(overlay.startTime)} · {formatSeconds(overlay.duration)}
        </span>
      </div>

      <PanelSection title="Text">
        <div className="space-y-2">
          <input
            aria-label="Primary text"
            value={overlay.title}
            maxLength={80}
            placeholder="Primary text"
            onChange={(event) => updateOverlay(overlay.id, { title: event.target.value }, textKey('title'))}
            className={fieldClass}
          />
          {HAS_SUBTITLE.has(overlay.template) ? (
            <input
              aria-label="Secondary text"
              value={overlay.subtitle ?? ''}
              maxLength={120}
              placeholder="Secondary text"
              onChange={(event) =>
                updateOverlay(overlay.id, { subtitle: event.target.value }, textKey('subtitle'))
              }
              className={fieldClass}
            />
          ) : null}
        </div>
      </PanelSection>

      <PanelSection title="Style">
        <div className="mb-4 flex items-center gap-1.5" role="group" aria-label="Accent color">
          {ACCENT_SWATCHES.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`Accent ${color}`}
              aria-pressed={overlay.accentColor.toLowerCase() === color.toLowerCase()}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => updateOverlay(overlay.id, { accentColor: color })}
              className={`size-6 rounded-full ring-offset-2 ring-offset-panel ${
                overlay.accentColor.toLowerCase() === color.toLowerCase() ? 'ring-2 ring-ink' : 'ring-1 ring-white/10'
              }`}
              style={{ backgroundColor: color }}
            />
          ))}
          <label className="relative ml-1 size-6 cursor-pointer overflow-hidden rounded-full ring-1 ring-line-strong" title="Custom color">
            <span className="absolute inset-0 bg-[conic-gradient(#f43f5e,#f59e0b,#10b981,#38bdf8,#6366f1,#d946ef,#f43f5e)]" />
            <input
              type="color"
              aria-label="Custom accent color"
              value={overlay.accentColor.length === 7 ? overlay.accentColor : '#6366f1'}
              onChange={(event) => updateOverlay(overlay.id, { accentColor: event.target.value }, textKey('accent'))}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          </label>
        </div>

        <span className="mb-1.5 block text-xs text-ink-muted">Position</span>
        <div
          role="radiogroup"
          aria-label="Position"
          className="relative mb-4 aspect-video w-full rounded-md bg-app ring-1 ring-line"
        >
          {OVERLAY_POSITIONS.map((position) => {
            const active = overlay.position === position.id;
            return (
              <button
                key={position.id}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={position.label}
                title={position.label}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => updateOverlay(overlay.id, { position: position.id })}
                className={`absolute grid h-[18%] w-[26%] place-items-center rounded-[4px] text-[10px] transition-colors ${POSITION_SPOT[position.id]} ${
                  active
                    ? 'bg-overlay-selected/25 text-ink ring-1 ring-overlay-selected'
                    : 'bg-elevated text-ink-faint ring-1 ring-line hover:text-ink hover:ring-line-strong'
                }`}
              >
                {position.label}
              </button>
            );
          })}
        </div>

        <div className="space-y-3">
          <StudioSlider
            label="Scale"
            value={overlay.scale}
            min={OVERLAY_SCALE_MIN}
            max={OVERLAY_SCALE_MAX}
            step={0.01}
            origin={1}
            format={(value) => `${value.toFixed(2)}×`}
            historyKey={`overlay:${overlay.id}:scale`}
            onChange={(value, options) => updateOverlay(overlay.id, { scale: value }, options)}
            onReset={() => updateOverlay(overlay.id, { scale: 1 })}
          />
          <StudioSlider
            label="Fade in"
            value={overlay.fadeIn}
            min={0}
            max={OVERLAY_FADE_MAX}
            step={0.05}
            format={(value) => `${value.toFixed(2)}s`}
            historyKey={`overlay:${overlay.id}:fadeIn`}
            onChange={(value, options) => updateOverlay(overlay.id, { fadeIn: value }, options)}
            onReset={() => updateOverlay(overlay.id, { fadeIn: template?.defaults.fadeIn ?? 0.4 })}
          />
          <StudioSlider
            label="Fade out"
            value={overlay.fadeOut}
            min={0}
            max={OVERLAY_FADE_MAX}
            step={0.05}
            format={(value) => `${value.toFixed(2)}s`}
            historyKey={`overlay:${overlay.id}:fadeOut`}
            onChange={(value, options) => updateOverlay(overlay.id, { fadeOut: value }, options)}
            onReset={() => updateOverlay(overlay.id, { fadeOut: template?.defaults.fadeOut ?? 0.4 })}
          />
        </div>
      </PanelSection>

      <PanelSection>
        <div className="flex gap-2">
          <PanelButton
            icon={<Crosshair size={13} />}
            onClick={() => playback.seek(overlay.startTime + Math.min(overlay.fadeIn + 0.2, overlay.duration / 2), { settle: true })}
          >
            Jump to element
          </PanelButton>
          <PanelButton tone="danger" icon={<Trash size={13} />} onClick={() => deleteSelection()}>
            Delete
          </PanelButton>
        </div>
      </PanelSection>
    </>
  );
}
