import { Check, ChevronDown, Download, FolderInput, Palette, RotateCcw, Save, Copy, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  BUILT_IN_PRESETS,
  GRADE_PARAMS,
  ORIGINAL_PRESET_ID,
  PRESET_NAME_MAX_LENGTH,
  parseCustomPresets,
  resolveEffectiveGrade,
  serializeCustomPresets,
  type GradeParamMeta,
} from '../../data/colorPresets';
import { PRESET_THUMBNAIL_HEIGHT, PRESET_THUMBNAIL_WIDTH, PresetThumbnailRenderer } from '../../engine/presetThumbnails';
import { renderClipStill } from '../../engine/thumbnails';
import { useGradeTargetClip, useGradeTargetIsSelected } from '../../hooks/useGradeTarget';
import { selectAllPresets, useStudioStore } from '../../store/useStudioStore';
import type { ColorGradeParamKey, ColorPreset, TimelineClip } from '../../types/studio';
import { downloadText } from '../../ui/download';
import { showToast } from '../../ui/toastStore';
import { clamp } from '../../utils/math';
import { EmptyState, PanelButton, PanelSection } from '../ui/PanelParts';
import { StudioSlider } from '../ui/StudioSlider';

let thumbnailRenderer: PresetThumbnailRenderer | null = null;
let stillVersion = 0;

const PARAM_GROUPS: readonly { title: string; keys: readonly ColorGradeParamKey[] }[] = [
  { title: 'Light', keys: ['exposure', 'contrast', 'highlights', 'shadows'] },
  { title: 'Color', keys: ['saturation', 'temperature', 'tint'] },
  { title: 'Finish', keys: ['vignette', 'fade'] },
];

const PARAM_META = Object.fromEntries(GRADE_PARAMS.map((meta) => [meta.key, meta])) as Record<
  ColorGradeParamKey,
  GradeParamMeta
>;

function formatParam(meta: GradeParamMeta, value: number): string {
  const fixed = value.toFixed(2);
  return meta.min < 0 && value > 0.004 ? `+${fixed}` : fixed === '-0.00' ? '0.00' : fixed;
}

/**
 * Smart presets (PROJECT_SPEC FR-3.3): live-graded preset cards, one master Intensity slider, and
 * the nine fine-tune controls tucked into a drawer.
 */
export function ColorPresetsPanel() {
  const clip = useGradeTargetClip();
  const viaSelection = useGradeTargetIsSelected();
  const asset = useStudioStore((state) => state.assets.find((item) => item.id === clip?.assetId));
  const presets = useStudioStore(selectAllPresets);
  const customPresets = useStudioStore((state) => state.customPresets);
  const lastSyncedTime = useStudioStore((state) => state.lastSyncedTime);
  const cardCanvases = useRef(new Map<string, HTMLCanvasElement>());
  const stillRef = useRef<HTMLCanvasElement | null>(null);

  // Thumbnail source: the clip's frame under the playhead, or its middle if the playhead is elsewhere.
  const sourceTime = clip
    ? clip.sourceStart +
      (lastSyncedTime >= clip.startTime && lastSyncedTime < clip.startTime + clip.duration
        ? lastSyncedTime - clip.startTime
        : clip.duration / 2)
    : 0;

  // Thumbnails depend on which clip and frame, not on the clip's own grade.
  const clipId = clip?.id;
  useEffect(() => {
    if (!clipId || !asset) return;
    let cancelled = false;
    const frame = window.requestAnimationFrame(() => {
      const still = (stillRef.current ??= document.createElement('canvas'));
      still.width = PRESET_THUMBNAIL_WIDTH;
      still.height = PRESET_THUMBNAIL_HEIGHT;
      void renderClipStill(asset, sourceTime, still).then((drawn) => {
        if (cancelled || !drawn) return;
        stillVersion += 1;
        const image = { source: still, width: still.width, height: still.height, version: stillVersion };
        thumbnailRenderer ??= new PresetThumbnailRenderer();
        for (const preset of presets) {
          const canvas = cardCanvases.current.get(preset.id);
          if (!canvas) continue;
          const grade = resolveEffectiveGrade({ presetId: preset.id, intensity: 1, overrides: {} }, presets);
          thumbnailRenderer.draw(image, grade, canvas);
        }
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, [clipId, asset, sourceTime, presets]);

  if (!clip) {
    return (
      <EmptyState icon={<Palette size={18} strokeWidth={1.5} />} title="No clip to grade">
        Select a clip on the timeline, or park the playhead over one.
      </EmptyState>
    );
  }

  const registerCanvas = (presetId: string) => (canvas: HTMLCanvasElement | null) => {
    if (canvas) cardCanvases.current.set(presetId, canvas);
    else cardCanvases.current.delete(presetId);
  };

  return (
    <div>
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: asset?.accentColor }} />
        <span className="truncate text-sm font-medium text-ink">{clip.name}</span>
        <span className="ml-auto shrink-0 text-2xs text-ink-faint">
          {viaSelection ? 'Selected clip' : 'Under playhead'}
        </span>
      </div>

      <PanelSection title="Looks">
        <PresetGrid presets={BUILT_IN_PRESETS} clip={clip} registerCanvas={registerCanvas} />
      </PanelSection>

      <CustomPresetsSection clip={clip} customPresets={customPresets} registerCanvas={registerCanvas} />

      <IntensitySection clip={clip} presets={presets} />
      <FineTuneSection clip={clip} presets={presets} />
      <GradeActions clip={clip} presets={presets} />
    </div>
  );
}

function PresetGrid({
  presets,
  clip,
  registerCanvas,
  onDelete,
}: {
  presets: readonly ColorPreset[];
  clip: TimelineClip;
  registerCanvas: (presetId: string) => (canvas: HTMLCanvasElement | null) => void;
  onDelete?: (preset: ColorPreset) => void;
}) {
  const applyPreset = useStudioStore((state) => state.applyPreset);
  return (
    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Color presets">
      {presets.map((preset) => {
        const active = clip.color.presetId === preset.id;
        return (
          <div key={preset.id} className="group/card relative">
            <button
              type="button"
              aria-pressed={active}
              aria-label={`${preset.name} look`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => applyPreset(clip.id, preset.id)}
              className={`block w-full overflow-hidden rounded-lg bg-elevated text-left transition-shadow ${
                active ? 'ring-2 ring-ink' : 'ring-1 ring-line hover:ring-line-strong'
              }`}
            >
              <canvas
                ref={registerCanvas(preset.id)}
                width={PRESET_THUMBNAIL_WIDTH}
                height={PRESET_THUMBNAIL_HEIGHT}
                aria-hidden="true"
                className="block aspect-video w-full bg-black"
              />
              <span className="flex items-center gap-1.5 px-2 py-1.5">
                <span className="truncate text-xs font-medium text-ink">{preset.name}</span>
              </span>
              <span className="block px-2 pb-1.5 text-[10px] text-ink-faint">
                {preset.id === ORIGINAL_PRESET_ID ? 'Neutral' : preset.category}
              </span>
            </button>
            {active ? (
              <span className="pointer-events-none absolute top-1.5 left-1.5 grid size-4 place-items-center rounded-full bg-ink text-app">
                <Check size={11} strokeWidth={3} />
              </span>
            ) : null}
            {onDelete ? (
              <button
                type="button"
                aria-label={`Delete ${preset.name}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onDelete(preset)}
                className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-black/70 text-ink-muted opacity-0 transition-opacity group-hover/card:opacity-100 hover:text-ink focus-visible:opacity-100"
              >
                <X size={12} strokeWidth={2} />
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function CustomPresetsSection({
  clip,
  customPresets,
  registerCanvas,
}: {
  clip: TimelineClip;
  customPresets: readonly ColorPreset[];
  registerCanvas: (presetId: string) => (canvas: HTMLCanvasElement | null) => void;
}) {
  const deleteCustomPreset = useStudioStore((state) => state.deleteCustomPreset);
  const importCustomPresets = useStudioStore((state) => state.importCustomPresets);
  const fileRef = useRef<HTMLInputElement>(null);

  const importFile = async (file: File) => {
    try {
      const parsed = parseCustomPresets(JSON.parse(await file.text()) as unknown);
      if (!parsed) throw new Error('not a preset file');
      const added = importCustomPresets(parsed);
      showToast(added > 0 ? `Imported ${added} preset${added === 1 ? '' : 's'}.` : 'Those presets are already here.', {
        tone: added > 0 ? 'success' : 'info',
      });
    } catch {
      showToast("That file isn't a Mini Studio preset export.", { tone: 'warning' });
    }
  };

  return (
    <PanelSection
      title="Your looks"
      action={
        <>
          <PanelButton size="sm" tone="ghost" icon={<FolderInput size={13} />} onClick={() => fileRef.current?.click()}>
            Import
          </PanelButton>
          <PanelButton
            size="sm"
            tone="ghost"
            icon={<Download size={13} />}
            disabled={customPresets.length === 0}
            onClick={() => downloadText('mini-studio-presets.json', serializeCustomPresets(customPresets))}
          >
            Export
          </PanelButton>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Import presets file"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void importFile(file);
            }}
          />
        </>
      }
    >
      {customPresets.length > 0 ? (
        <PresetGrid
          presets={customPresets}
          clip={clip}
          registerCanvas={registerCanvas}
          onDelete={(preset) => {
            deleteCustomPreset(preset.id);
            showToast(`Deleted “${preset.name}”. Clips using it keep their look.`);
          }}
        />
      ) : (
        <p className="text-2xs leading-relaxed text-ink-faint">
          Tweak a look below, then save it to reuse on other clips. Saved looks stay in this browser.
        </p>
      )}
    </PanelSection>
  );
}

function IntensitySection({ clip, presets }: { clip: TimelineClip; presets: readonly ColorPreset[] }) {
  const setIntensity = useStudioStore((state) => state.setIntensity);
  const isOriginal = clip.color.presetId === ORIGINAL_PRESET_ID;
  const presetName = presets.find((preset) => preset.id === clip.color.presetId)?.name ?? 'Look';
  return (
    <PanelSection>
      <StudioSlider
        label={isOriginal ? 'Intensity' : `Intensity · ${presetName}`}
        value={isOriginal ? 1 : clip.color.intensity}
        min={0}
        max={1}
        step={0.01}
        format={(value) => `${Math.round(value * 100)}%`}
        historyKey={`grade:${clip.id}:intensity`}
        disabled={isOriginal}
        hint={isOriginal ? 'Choose a look above to set its strength.' : undefined}
        onChange={(value, options) => setIntensity(clip.id, value, options)}
        onReset={() => setIntensity(clip.id, 1)}
      />
    </PanelSection>
  );
}

function FineTuneSection({ clip, presets }: { clip: TimelineClip; presets: readonly ColorPreset[] }) {
  const [open, setOpen] = useState(false);
  const setGradeParam = useStudioStore((state) => state.setGradeParam);
  const resetGradeParam = useStudioStore((state) => state.resetGradeParam);
  const grade = resolveEffectiveGrade(clip.color, presets);
  const tweaks = Object.keys(clip.color.overrides).length;

  return (
    <section className="border-b border-line">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="fine-tune-controls"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-elevated/50"
      >
        <span className="text-xs font-medium text-ink">Fine-Tune Controls</span>
        {tweaks > 0 ? (
          <span className="rounded-full bg-accent-indigo/15 px-1.5 text-[10px] font-medium text-accent-indigo">
            {tweaks} tweaked
          </span>
        ) : null}
        <ChevronDown
          size={14}
          strokeWidth={1.75}
          className={`ml-auto text-ink-subtle transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open ? (
        <div id="fine-tune-controls" className="space-y-4 px-4 pb-4">
          {PARAM_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2.5">
              <h4 className="text-[10px] font-semibold tracking-wider text-ink-faint uppercase">{group.title}</h4>
              {group.keys.map((key) => {
                const meta = PARAM_META[key];
                const tweaked = clip.color.overrides[key] !== undefined;
                return (
                  <StudioSlider
                    key={key}
                    label={meta.label}
                    value={clamp(grade[key], meta.min, meta.max)}
                    min={meta.min}
                    max={meta.max}
                    step={meta.step}
                    origin={meta.min < 0 ? 0 : meta.min}
                    variant={key === 'temperature' ? 'temperature' : key === 'tint' ? 'tint' : undefined}
                    format={(value) => formatParam(meta, value)}
                    historyKey={`grade:${clip.id}:${key}`}
                    badge={
                      tweaked ? (
                        <span className="size-1.5 rounded-full bg-accent-indigo" title="Adjusted from the look" />
                      ) : null
                    }
                    onChange={(value, options) => setGradeParam(clip.id, key, value, options)}
                    onReset={() => resetGradeParam(clip.id, key)}
                  />
                );
              })}
            </div>
          ))}
          <p className="text-2xs text-ink-faint">Double-click a slider to return it to the look’s value.</p>
        </div>
      ) : null}
    </section>
  );
}

function GradeActions({ clip, presets }: { clip: TimelineClip; presets: readonly ColorPreset[] }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const saveCustomPreset = useStudioStore((state) => state.saveCustomPreset);
  const applyGradeToAll = useStudioStore((state) => state.applyGradeToAll);
  const resetGrade = useStudioStore((state) => state.resetGrade);
  const clipCount = useStudioStore((state) => state.doc.clips.length);
  const presetName = presets.find((preset) => preset.id === clip.color.presetId)?.name ?? 'This look';

  const save = (event: FormEvent) => {
    event.preventDefault();
    const id = saveCustomPreset(clip.id, name || `${presetName} Custom`);
    if (id) showToast('Saved to Your looks.', { tone: 'success' });
    setNaming(false);
    setName('');
  };

  return (
    <PanelSection>
      {naming ? (
        <form onSubmit={save} className="mb-2 flex gap-2">
          <input
            autoFocus
            value={name}
            maxLength={PRESET_NAME_MAX_LENGTH}
            placeholder="Name this look"
            aria-label="Preset name"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                setNaming(false);
              }
            }}
            className="h-8 min-w-0 flex-1 rounded-md bg-app px-2.5 text-xs text-ink ring-1 ring-line outline-none placeholder:text-ink-faint focus:ring-accent-indigo"
          />
          <PanelButton type="submit" tone="primary">
            Save
          </PanelButton>
        </form>
      ) : (
        <PanelButton className="mb-2 w-full" icon={<Save size={13} />} onClick={() => setNaming(true)}>
          Save as Preset
        </PanelButton>
      )}
      <div className="grid grid-cols-2 gap-2">
        <PanelButton
          icon={<Copy size={13} />}
          disabled={clipCount < 2}
          onClick={() => {
            applyGradeToAll(clip.id);
            showToast(`Applied ${presetName} to all ${clipCount} clips.`, { tone: 'success' });
          }}
        >
          Apply to All
        </PanelButton>
        <PanelButton tone="ghost" icon={<RotateCcw size={13} />} onClick={() => resetGrade(clip.id)}>
          Reset Grade
        </PanelButton>
      </div>
    </PanelSection>
  );
}
