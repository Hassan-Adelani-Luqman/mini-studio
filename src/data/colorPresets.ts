/**
 * Color grade presets and grade resolution.
 *
 * A clip's effective grade = lerp(neutral, preset, intensity) + fine-tune offsets, each parameter
 * then clamped to its range. Offsets survive intensity changes; choosing another preset clears them.
 */
import type {
  ClipColorState,
  ColorGradeParamKey,
  ColorGradeParams,
  ColorPreset,
  TimelineDocument,
} from '../types/studio';
import { isFiniteNumber, isNonEmptyString, isRecord, isUnknownArray } from '../utils/guards';
import { clamp, lerp } from '../utils/math';

export const DEFAULT_GRADE: Readonly<ColorGradeParams> = Object.freeze({
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
  vignette: 0,
  fade: 0,
});

export const ORIGINAL_PRESET_ID = 'original';

export interface GradeParamMeta {
  key: ColorGradeParamKey;
  label: string;
  min: number;
  max: number;
  step: number;
}

/** Display order and ranges for the Fine-Tune sliders. */
export const GRADE_PARAMS: readonly GradeParamMeta[] = [
  { key: 'exposure', label: 'Exposure', min: -1, max: 1, step: 0.01 },
  { key: 'contrast', label: 'Contrast', min: -1, max: 1, step: 0.01 },
  { key: 'saturation', label: 'Saturation', min: -1, max: 1, step: 0.01 },
  { key: 'temperature', label: 'Temperature', min: -1, max: 1, step: 0.01 },
  { key: 'tint', label: 'Tint', min: -1, max: 1, step: 0.01 },
  { key: 'highlights', label: 'Highlights', min: -1, max: 1, step: 0.01 },
  { key: 'shadows', label: 'Shadows', min: -1, max: 1, step: 0.01 },
  { key: 'vignette', label: 'Vignette', min: 0, max: 1, step: 0.01 },
  { key: 'fade', label: 'Fade', min: 0, max: 0.5, step: 0.005 },
];

export const GRADE_PARAM_KEYS: readonly ColorGradeParamKey[] = GRADE_PARAMS.map((param) => param.key);

const PARAM_RANGE = Object.fromEntries(
  GRADE_PARAMS.map((param) => [param.key, [param.min, param.max] as const]),
) as Record<ColorGradeParamKey, readonly [number, number]>;

export function clampGradeParam(key: ColorGradeParamKey, value: number): number {
  const [min, max] = PARAM_RANGE[key];
  return clamp(value, min, max);
}

function grade(params: Partial<ColorGradeParams>): ColorGradeParams {
  return { ...DEFAULT_GRADE, ...params };
}

export const BUILT_IN_PRESETS: readonly ColorPreset[] = [
  {
    id: ORIGINAL_PRESET_ID,
    name: 'Original',
    category: 'Editorial',
    params: grade({}),
  },
  {
    id: 'cinema-teal-orange',
    name: 'Teal & Orange Cinema',
    category: 'Cinematic',
    params: grade({
      exposure: 0.02,
      contrast: 0.28,
      saturation: 0.18,
      temperature: 0.22,
      tint: -0.12,
      highlights: -0.16,
      shadows: 0.1,
      vignette: 0.3,
      fade: 0.02,
    }),
  },
  {
    id: 'golden-hour',
    name: 'Warm Golden Hour',
    category: 'Cinematic',
    params: grade({
      exposure: 0.08,
      contrast: 0.1,
      saturation: 0.2,
      temperature: 0.55,
      tint: 0.08,
      highlights: -0.1,
      shadows: 0.15,
      vignette: 0.25,
      fade: 0.03,
    }),
  },
  {
    id: 'noir-mono',
    name: 'High-Contrast Noir',
    category: 'Stylized',
    params: grade({
      contrast: 0.55,
      saturation: -1,
      highlights: -0.05,
      shadows: -0.25,
      vignette: 0.55,
      fade: 0.04,
    }),
  },
  {
    id: 'muted-editorial',
    name: 'Matte Editorial Film',
    category: 'Editorial',
    params: grade({
      exposure: 0.05,
      contrast: -0.15,
      saturation: -0.35,
      temperature: 0.08,
      tint: 0.03,
      highlights: -0.2,
      shadows: 0.25,
      vignette: 0.12,
      fade: 0.22,
    }),
  },
  {
    id: 'crisp-broadcast',
    name: 'Clean Tech Broadcast',
    category: 'Broadcast',
    params: grade({
      exposure: 0.06,
      contrast: 0.18,
      saturation: 0.12,
      temperature: -0.04,
      highlights: -0.12,
      shadows: 0.12,
    }),
  },
  {
    id: 'kodak-warm',
    name: '2383 Warm Print',
    category: 'Cinematic',
    params: grade({
      exposure: -0.02,
      contrast: 0.3,
      saturation: 0.08,
      temperature: 0.3,
      tint: -0.06,
      highlights: -0.18,
      shadows: -0.08,
      vignette: 0.2,
      fade: 0.08,
    }),
  },
  {
    id: 'cyber-cool',
    name: 'Cool Neon Contrast',
    category: 'Stylized',
    params: grade({
      contrast: 0.35,
      saturation: 0.3,
      temperature: -0.5,
      tint: 0.22,
      highlights: 0.05,
      shadows: -0.15,
      vignette: 0.35,
    }),
  },
];

export function createDefaultColorState(): ClipColorState {
  return { presetId: ORIGINAL_PRESET_ID, intensity: 1, overrides: {} };
}

export function findPreset(
  presets: readonly ColorPreset[],
  presetId: string,
): ColorPreset | undefined {
  return presets.find((preset) => preset.id === presetId);
}

/** Value of one parameter before fine-tune offsets: neutral + (preset − neutral) × intensity. */
export function resolvePresetValue(
  color: ClipColorState,
  presets: readonly ColorPreset[],
  key: ColorGradeParamKey,
): number {
  const preset = findPreset(presets, color.presetId);
  const target = preset ? preset.params[key] : DEFAULT_GRADE[key];
  return lerp(DEFAULT_GRADE[key], target, clamp(color.intensity, 0, 1));
}

/**
 * The grade a clip is rendered with. An unknown preset id resolves to neutral, so a missing
 * custom preset can never break rendering.
 */
export function resolveEffectiveGrade(
  color: ClipColorState,
  presets: readonly ColorPreset[],
): ColorGradeParams {
  const result = { ...DEFAULT_GRADE };
  for (const key of GRADE_PARAM_KEYS) {
    const offset = color.overrides[key] ?? 0;
    result[key] = clampGradeParam(key, resolvePresetValue(color, presets, key) + offset);
  }
  return result;
}

/** The offset to store so that `key` resolves to `value` at the clip's current preset and intensity. */
export function offsetForValue(
  color: ClipColorState,
  presets: readonly ColorPreset[],
  key: ColorGradeParamKey,
  value: number,
): number {
  return clampGradeParam(key, value) - resolvePresetValue(color, presets, key);
}

export function isNeutralGrade(params: ColorGradeParams): boolean {
  return GRADE_PARAM_KEYS.every((key) => Math.abs(params[key]) < 1e-6);
}

/** Drops zero entries so `overrides` stays minimal (and compares equal when untouched). */
export function compactOverrides(overrides: Partial<ColorGradeParams>): Partial<ColorGradeParams> {
  const result: Partial<ColorGradeParams> = {};
  for (const key of GRADE_PARAM_KEYS) {
    const value = overrides[key];
    if (value !== undefined && Math.abs(value) >= 1e-6) result[key] = value;
  }
  return result;
}

/**
 * Rewrites clips that use `preset` so they keep looking the same without it: preset becomes
 * Original and the full effective grade moves into the offsets. Used before deleting a preset.
 */
export function bakePresetIntoDocument(
  doc: TimelineDocument,
  preset: ColorPreset,
): TimelineDocument {
  if (!doc.clips.some((clip) => clip.color.presetId === preset.id)) return doc;
  return {
    ...doc,
    clips: doc.clips.map((clip) =>
      clip.color.presetId === preset.id
        ? {
            ...clip,
            color: {
              presetId: ORIGINAL_PRESET_ID,
              intensity: 1,
              overrides: compactOverrides(resolveEffectiveGrade(clip.color, [preset])),
            },
          }
        : clip,
    ),
  };
}

// ─── Custom preset import / export ──────────────────────────────────────────────────────────────

export const PRESET_EXPORT_FORMAT = 'mini-studio/color-presets';
export const PRESET_NAME_MAX_LENGTH = 40;

export function createCustomPreset(id: string, name: string, params: ColorGradeParams): ColorPreset {
  return {
    id,
    name: name.trim().slice(0, PRESET_NAME_MAX_LENGTH) || 'Custom Look',
    category: 'Custom',
    isCustom: true,
    params: { ...params },
  };
}

export function serializeCustomPresets(presets: readonly ColorPreset[]): string {
  return JSON.stringify(
    { format: PRESET_EXPORT_FORMAT, version: 1, presets: presets.filter((preset) => preset.isCustom) },
    null,
    2,
  );
}

function parseGradeParams(value: unknown): ColorGradeParams | null {
  if (!isRecord(value)) return null;
  const params = { ...DEFAULT_GRADE };
  for (const key of GRADE_PARAM_KEYS) {
    const raw = value[key];
    if (raw === undefined) continue;
    if (!isFiniteNumber(raw)) return null;
    params[key] = clampGradeParam(key, raw);
  }
  return params;
}

/** Validates one stored or imported preset. Missing parameters default to neutral; bad ones reject it. */
export function parseCustomPreset(value: unknown): ColorPreset | null {
  if (!isRecord(value) || !isNonEmptyString(value.id) || !isNonEmptyString(value.name)) return null;
  const params = parseGradeParams(value.params);
  return params ? createCustomPreset(value.id, value.name, params) : null;
}

/**
 * Accepts an export file (`{ format, presets: [...] }`) or a bare array. Invalid entries are skipped.
 * Returns null when the input is not a preset collection at all.
 */
export function parseCustomPresets(input: unknown): ColorPreset[] | null {
  const list = isUnknownArray(input) ? input : isRecord(input) ? input.presets : undefined;
  if (!isUnknownArray(list)) return null;
  return list.flatMap((entry) => {
    const preset = parseCustomPreset(entry);
    return preset ? [preset] : [];
  });
}
