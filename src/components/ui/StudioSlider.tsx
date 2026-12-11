import { useId, type CSSProperties, type ReactNode } from 'react';
import { studioStore, type EditOptions } from '../../store/useStudioStore';

interface StudioSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Display value, e.g. `+0.24`, `70%`, `1.2s`. */
  format: (value: number) => string;
  onChange: (value: number, options: EditOptions) => void;
  /** Double-click resets (e.g. back to the preset's value). */
  onReset?: () => void;
  /** Merge key for keyboard nudges, so a burst of arrow presses is one undo step. */
  historyKey: string;
  /** Fill from this value outward (0 for ±1 parameters); defaults to `min`. */
  origin?: number;
  variant?: 'temperature' | 'tint';
  disabled?: boolean;
  /** Extra marker shown next to the label, e.g. a "tweaked" dot. */
  badge?: ReactNode;
  hint?: string;
}

/**
 * Inspector slider. A pointer drag is one undo step (transaction from pointerdown to release,
 * PROJECT_SPEC FR-7.2); keyboard changes merge by `historyKey`; double-click resets.
 */
export function StudioSlider({
  label,
  value,
  min,
  max,
  step = 0.01,
  format,
  onChange,
  onReset,
  historyKey,
  origin,
  variant,
  disabled,
  badge,
  hint,
}: StudioSliderProps) {
  const id = useId();
  const span = max - min || 1;
  const percent = (v: number) => `${(((Math.min(max, Math.max(min, v)) - min) / span) * 100).toFixed(2)}%`;
  const from = origin ?? min;
  const style = {
    '--range-from': percent(Math.min(from, value)),
    '--range-fill': percent(Math.max(from, value)),
  } as CSSProperties;

  const beginDrag = () => {
    const store = studioStore.getState();
    store.beginTransaction();
    const end = () => {
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      studioStore.getState().commitTransaction();
    };
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
  };

  return (
    <div className={disabled ? 'opacity-60' : undefined}>
      <div className="mb-0.5 flex items-center gap-1.5">
        <label htmlFor={id} className="text-xs text-ink-muted">
          {label}
        </label>
        {badge}
        <span className="timecode ml-auto text-2xs text-ink">{format(value)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={format(value)}
        title={onReset ? 'Double-click to reset' : undefined}
        onPointerDown={(event) => {
          if (event.button === 0 && !disabled) beginDrag();
        }}
        onChange={(event) => onChange(Number(event.target.value), { mergeKey: historyKey })}
        onDoubleClick={onReset}
        className={`studio-range block w-full ${variant ? `studio-range--${variant}` : ''}`}
        style={style}
      />
      {hint ? <p className="mt-0.5 text-2xs text-ink-faint">{hint}</p> : null}
    </div>
  );
}
