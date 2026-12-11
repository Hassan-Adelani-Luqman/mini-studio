import { beforeEach, describe, expect, it } from 'vitest';
import { BUILT_IN_PRESETS, DEFAULT_GRADE, createCustomPreset, resolveEffectiveGrade } from '../data/colorPresets';
import { KEYMAP_PROFILES } from '../data/keymapProfiles';
import {
  STORAGE_KEY,
  createStudioStore,
  selectActiveBindings,
  selectAllPresets,
  type StudioStoreApi,
} from '../store/useStudioStore';
import { createMemoryStorage } from './memoryStorage';

let storage: ReturnType<typeof createMemoryStorage>;
let store: StudioStoreApi;
const state = () => store.getState();
const clip = (id: string) => state().doc.clips.find((candidate) => candidate.id === id);
const effective = (id: string) => {
  const color = clip(id)?.color;
  if (!color) throw new Error(`no clip ${id}`);
  return resolveEffectiveGrade(color, selectAllPresets(state()));
};

beforeEach(() => {
  storage = createMemoryStorage();
  store = createStudioStore({ storage });
});

describe('demo project', () => {
  it('starts with three clips, one transition and one overlay, ready to play', () => {
    expect(state().doc.clips.map((item) => item.name)).toEqual(['Golden Coast', 'Neon City', 'Studio Voice']);
    expect(state().doc.transitions).toHaveLength(1);
    expect(state().doc.overlays).toHaveLength(1);
    expect(state().assets).toHaveLength(4);
    expect(state().history.past).toHaveLength(0);
  });

  it('reset restores the demo and clears history but keeps preferences', () => {
    state().setKeymapProfile('final-cut-pro');
    state().splitAt(3);
    state().select({ type: 'clip', id: 'clip-neon-city' });
    state().resetDemoProject();
    expect(state().doc.clips).toHaveLength(3);
    expect(state().history.past).toHaveLength(0);
    expect(state().selection.type).toBeNull();
    expect(state().keymap.activeProfileId).toBe('final-cut-pro');
  });
});

describe('editing actions', () => {
  it('splits at the playhead and reports when there is nothing to split', () => {
    expect(state().splitAt(9)).toBe('split');
    expect(state().doc.clips).toHaveLength(4);
    expect(state().splitAt(40)).toBe('no-clip');
    expect(state().splitAt(12.2)).toBe('too-close-to-edge');
  });

  it('deletes and ripple-deletes the selection', () => {
    state().select({ type: 'clip', id: 'clip-neon-city' });
    state().deleteSelection({ ripple: true });
    expect(clip('clip-studio-voice')?.startTime).toBe(6);
    expect(state().doc.transitions).toHaveLength(0);
    expect(state().selection.type).toBeNull();

    state().select({ type: 'overlay', id: 'overlay-intro-lower-third' });
    expect(state().deleteSelection()).toBe(true);
    expect(state().doc.overlays).toHaveLength(0);
    expect(state().deleteSelection()).toBe(false);
  });

  it('adds a transition on an open seam and switches the inspector to it', () => {
    const id = state().setSeamTransition('clip-neon-city', 'clip-studio-voice', 'dip-to-black');
    expect(id).not.toBeNull();
    expect(state().selection).toEqual({ type: 'transition', id });
    expect(state().inspectorTab).toBe('transitions');
    expect(state().setSeamTransition('clip-golden-coast', 'clip-studio-voice', 'wipe-left')).toBeNull();
  });

  it('clamps transition durations against the adjacent clips', () => {
    state().setTransitionDuration('transition-coast-to-city', 9);
    expect(state().doc.transitions[0]?.duration).toBe(2);
    state().setTransitionDuration('transition-coast-to-city', 0);
    expect(state().doc.transitions[0]?.duration).toBe(0.2);
  });

  it('places dropped media at the drop time, inserting before a clip when dropped onto it', () => {
    const gapId = state().addClipFromAsset('asset-editorial-arch', 30);
    expect(clip(gapId ?? '')?.startTime).toBe(30);
    state().undo();
    const insertedId = state().addClipFromAsset('asset-editorial-arch', 2);
    expect(state().doc.clips.map((item) => item.id)).toEqual([
      insertedId,
      'clip-golden-coast',
      'clip-neon-city',
      'clip-studio-voice',
    ]);
    expect(clip('clip-golden-coast')?.startTime).toBe(6);
    expect(state().history.past).toHaveLength(1);
  });

  it('keeps custom preset names unique', () => {
    state().saveCustomPreset('clip-golden-coast', 'Look');
    state().saveCustomPreset('clip-neon-city', 'look');
    state().saveCustomPreset('clip-studio-voice', 'Look');
    expect(state().customPresets.map((preset) => preset.name)).toEqual(['Look', 'look 2', 'Look 3']);
  });

  it('appends media to the end of the video track', () => {
    const id = state().addClipFromAsset('asset-editorial-arch');
    expect(clip(id ?? '')).toMatchObject({ startTime: 18, duration: 6, sourceStart: 2 });
    expect(state().selection).toEqual({ type: 'clip', id });
  });

  it('adds overlays at the playhead and clamps inspector edits', () => {
    const id = state().addOverlay('callout-badge', 7.01);
    const overlay = () => state().doc.overlays.find((item) => item.id === id);
    expect(overlay()?.startTime).toBeCloseTo(7, 6);
    expect(state().inspectorTab).toBe('elements');
    state().updateOverlay(id, { scale: 4, fadeIn: -1, title: 'NEW' });
    expect(overlay()).toMatchObject({ scale: 1.5, fadeIn: 0, title: 'NEW' });
  });
});

describe('color grading', () => {
  const id = 'clip-studio-voice';

  it('applying a preset from Original starts at full intensity and clears tweaks', () => {
    state().setGradeParam(id, 'exposure', 0.4);
    state().applyPreset(id, 'noir-mono');
    expect(clip(id)?.color).toEqual({ presetId: 'noir-mono', intensity: 1, overrides: {} });
  });

  it('switching between presets keeps the intensity', () => {
    state().applyPreset('clip-golden-coast', 'kodak-warm');
    expect(clip('clip-golden-coast')?.color.intensity).toBe(0.7);
  });

  it('fine-tune values hold their offset when intensity changes', () => {
    state().applyPreset(id, 'golden-hour');
    state().setGradeParam(id, 'exposure', 0.5);
    expect(effective(id).exposure).toBeCloseTo(0.5, 10);
    state().setIntensity(id, 0);
    expect(effective(id).exposure).toBeCloseTo(0.5 - 0.08, 10);
    state().resetGradeParam(id, 'exposure');
    expect(effective(id).exposure).toBe(0);
  });

  it('applies one clip grade to every clip', () => {
    state().applyGradeToAll('clip-neon-city');
    for (const item of state().doc.clips) expect(item.color).toEqual(clip('clip-neon-city')?.color);
  });

  it('saves the effective grade as a custom preset and switches the clip to it', () => {
    state().setGradeParam('clip-golden-coast', 'contrast', 0.4);
    const before = effective('clip-golden-coast');
    const presetId = state().saveCustomPreset('clip-golden-coast', '  Sunset Punch  ');
    expect(state().customPresets[0]).toMatchObject({ id: presetId, name: 'Sunset Punch', isCustom: true });
    expect(clip('clip-golden-coast')?.color).toEqual({ presetId, intensity: 1, overrides: {} });
    expect(effective('clip-golden-coast')).toEqual(before);
  });

  it('deleting a custom preset keeps every clip looking the same, even after undo', () => {
    const presetId = state().saveCustomPreset('clip-golden-coast', 'Look') ?? '';
    state().applyPreset('clip-neon-city', presetId);
    const looks = { coast: effective('clip-golden-coast'), city: effective('clip-neon-city') };

    state().deleteCustomPreset(presetId);
    expect(state().customPresets).toHaveLength(0);
    expect(effective('clip-golden-coast')).toEqual(looks.coast);
    expect(effective('clip-neon-city')).toEqual(looks.city);

    // Undo the preset application on Neon City: the restored snapshot was baked too.
    state().undo();
    expect(clip('clip-neon-city')?.color.presetId).toBe('cyber-cool');
    expect(effective('clip-golden-coast')).toEqual(looks.coast);
  });

  it('imports presets without duplicating ones it already has', () => {
    const preset = createCustomPreset('imported', 'Imported', { ...DEFAULT_GRADE, saturation: -0.5 });
    expect(state().importCustomPresets([preset])).toBe(1);
    expect(state().importCustomPresets([preset])).toBe(0);
    const clash = createCustomPreset('golden-hour', 'Clash', DEFAULT_GRADE);
    expect(state().importCustomPresets([clash])).toBe(1);
    expect(state().customPresets[1]?.id).not.toBe('golden-hour');
    expect(selectAllPresets(state())).toHaveLength(BUILT_IN_PRESETS.length + 2);
  });
});

describe('keymap', () => {
  it('forks the active profile into Custom and resets back to it', () => {
    state().setKeymapProfile('premiere-pro');
    // There is no Custom keymap yet, so it cannot be activated.
    state().setKeymapProfile('custom');
    expect(state().keymap.activeProfileId).toBe('premiere-pro');

    const edited = { ...KEYMAP_PROFILES['premiere-pro'].bindings, toolRazor: 'X' };
    state().setCustomBindings(edited);
    expect(state().keymap).toMatchObject({ activeProfileId: 'custom', customBaseProfileId: 'premiere-pro' });
    expect(selectActiveBindings(state()).toolRazor).toBe('X');

    state().resetKeymapToDefaults();
    expect(state().keymap).toEqual({
      activeProfileId: 'premiere-pro',
      customBindings: null,
      customBaseProfileId: 'premiere-pro',
    });
  });
});

describe('persistence', () => {
  it('persists only preferences under the versioned key', () => {
    state().setKeymapProfile('final-cut-pro');
    state().setHudEnabled(false);
    state().splitAt(3);
    const saved = JSON.parse(storage.data.get(STORAGE_KEY) ?? 'null') as { state: Record<string, unknown> };
    expect(Object.keys(saved.state).sort()).toEqual(['customPresets', 'hudEnabled', 'keymap', 'welcomeDismissed']);

    const reloaded = createStudioStore({ storage }).getState();
    expect(reloaded.keymap.activeProfileId).toBe('final-cut-pro');
    expect(reloaded.hudEnabled).toBe(false);
    expect(reloaded.doc.clips).toHaveLength(3);
  });

  it('survives corrupted or hostile stored data', () => {
    const corrupt = createMemoryStorage({
      [STORAGE_KEY]: JSON.stringify({
        version: 1,
        state: {
          keymap: { activeProfileId: 'custom', customBindings: { playPause: 42 } },
          customPresets: [{ id: 'x', name: 'Ok', params: { exposure: 0.2 } }, { nope: true }],
          hudEnabled: 'yes',
        },
      }),
    });
    const loaded = createStudioStore({ storage: corrupt }).getState();
    expect(loaded.keymap.activeProfileId).toBe('studio-default');
    expect(loaded.customPresets.map((preset) => preset.id)).toEqual(['x']);
    expect(loaded.hudEnabled).toBe(true);

    const garbage = createStudioStore({ storage: createMemoryStorage({ [STORAGE_KEY]: '{not json' }) });
    expect(garbage.getState().keymap.activeProfileId).toBe('studio-default');
  });
});
