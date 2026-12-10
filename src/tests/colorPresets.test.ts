import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_PRESETS,
  DEFAULT_GRADE,
  GRADE_PARAMS,
  bakePresetIntoDocument,
  createCustomPreset,
  findPreset,
  isNeutralGrade,
  offsetForValue,
  parseCustomPresets,
  resolveEffectiveGrade,
  serializeCustomPresets,
} from '../data/colorPresets';
import type { ClipColorState, ColorPreset } from '../types/studio';
import { makeClip, makeDoc } from './helpers';

const goldenHour = findPreset(BUILT_IN_PRESETS, 'golden-hour') as ColorPreset;
const color = (state: Partial<ClipColorState>): ClipColorState => ({
  presetId: 'golden-hour',
  intensity: 1,
  overrides: {},
  ...state,
});

describe('built-in presets', () => {
  it('ships the eight spec presets in order, starting with a neutral Original', () => {
    expect(BUILT_IN_PRESETS.map((preset) => preset.id)).toEqual([
      'original',
      'cinema-teal-orange',
      'golden-hour',
      'noir-mono',
      'muted-editorial',
      'crisp-broadcast',
      'kodak-warm',
      'cyber-cool',
    ]);
    expect(isNeutralGrade(BUILT_IN_PRESETS[0]?.params ?? DEFAULT_GRADE)).toBe(true);
  });

  it('keeps every preset parameter inside its slider range', () => {
    for (const preset of BUILT_IN_PRESETS) {
      for (const { key, min, max } of GRADE_PARAMS) {
        expect(preset.params[key], `${preset.id}.${key}`).toBeGreaterThanOrEqual(min);
        expect(preset.params[key], `${preset.id}.${key}`).toBeLessThanOrEqual(max);
      }
    }
  });
});

describe('resolveEffectiveGrade', () => {
  it('is neutral at 0% intensity and the preset at 100%', () => {
    expect(resolveEffectiveGrade(color({ intensity: 0 }), BUILT_IN_PRESETS)).toEqual(DEFAULT_GRADE);
    expect(resolveEffectiveGrade(color({ intensity: 1 }), BUILT_IN_PRESETS)).toEqual(goldenHour.params);
  });

  it('interpolates linearly between them', () => {
    const half = resolveEffectiveGrade(color({ intensity: 0.5 }), BUILT_IN_PRESETS);
    expect(half.temperature).toBeCloseTo(goldenHour.params.temperature / 2, 10);
    expect(half.fade).toBeCloseTo(goldenHour.params.fade / 2, 10);
  });

  it('adds fine-tune offsets on top and keeps them as intensity changes', () => {
    const tweaked = color({ intensity: 0.5, overrides: { exposure: 0.3 } });
    expect(resolveEffectiveGrade(tweaked, BUILT_IN_PRESETS).exposure).toBeCloseTo(
      goldenHour.params.exposure / 2 + 0.3,
      10,
    );
    const full = { ...tweaked, intensity: 1 };
    expect(resolveEffectiveGrade(full, BUILT_IN_PRESETS).exposure).toBeCloseTo(
      goldenHour.params.exposure + 0.3,
      10,
    );
  });

  it('clamps the result to each parameter range', () => {
    const extreme = color({ overrides: { temperature: 5, fade: 9, vignette: -3 } });
    const result = resolveEffectiveGrade(extreme, BUILT_IN_PRESETS);
    expect(result.temperature).toBe(1);
    expect(result.fade).toBe(0.5);
    expect(result.vignette).toBe(0);
  });

  it('falls back to neutral for an unknown preset id', () => {
    expect(resolveEffectiveGrade(color({ presetId: 'deleted' }), BUILT_IN_PRESETS)).toEqual(DEFAULT_GRADE);
  });

  it('computes the offset that makes a slider land on the value the user chose', () => {
    const state = color({ intensity: 0.4 });
    const offset = offsetForValue(state, BUILT_IN_PRESETS, 'contrast', 0.6);
    const result = resolveEffectiveGrade({ ...state, overrides: { contrast: offset } }, BUILT_IN_PRESETS);
    expect(result.contrast).toBeCloseTo(0.6, 10);
  });
});

describe('custom presets', () => {
  it('round-trips through export and import', () => {
    const preset = createCustomPreset('p1', 'My Look', { ...DEFAULT_GRADE, exposure: 0.25, fade: 0.1 });
    const parsed = parseCustomPresets(JSON.parse(serializeCustomPresets([preset])) as unknown);
    expect(parsed).toEqual([preset]);
  });

  it('accepts a bare array, skips invalid entries and clamps out-of-range values', () => {
    const parsed = parseCustomPresets([
      { id: 'ok', name: 'Fine', params: { exposure: 4 } },
      { id: 'bad', name: 'Broken', params: { exposure: 'loud' } },
      { name: 'No id', params: {} },
      'nonsense',
    ]);
    expect(parsed).toHaveLength(1);
    expect(parsed?.[0]).toMatchObject({ id: 'ok', category: 'Custom', isCustom: true });
    expect(parsed?.[0]?.params.exposure).toBe(1);
  });

  it('rejects input that is not a preset collection', () => {
    expect(parseCustomPresets({ hello: 'world' })).toBeNull();
    expect(parseCustomPresets(42)).toBeNull();
  });

  it('bakes a preset into clips so they look identical without it', () => {
    const custom = createCustomPreset('mine', 'Mine', { ...DEFAULT_GRADE, contrast: 0.5, tint: -0.2 });
    const clipColor = { presetId: 'mine', intensity: 0.5, overrides: { exposure: 0.1 } };
    const doc = makeDoc({ clips: [makeClip('a', 0, 4, { color: clipColor }), makeClip('b', 4, 4)] });
    const before = resolveEffectiveGrade(clipColor, [...BUILT_IN_PRESETS, custom]);

    const baked = bakePresetIntoDocument(doc, custom);
    const bakedClip = baked.clips[0];
    expect(bakedClip?.color.presetId).toBe('original');
    expect(resolveEffectiveGrade(bakedClip?.color ?? clipColor, BUILT_IN_PRESETS)).toEqual(before);
    expect(baked.clips[1]).toBe(doc.clips[1]);
  });
});
