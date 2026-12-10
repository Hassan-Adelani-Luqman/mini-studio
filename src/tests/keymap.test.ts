import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_PROFILE_IDS,
  COMMAND_IDS,
  KEYMAP_PROFILES,
  diffKeymaps,
  isKeyBindingMap,
  parseKeymapSettings,
  resolveBindings,
} from '../data/keymapProfiles';
import { comboToKeycaps, formatComboLabel, splitCombo } from '../keymap/normalizeKey';

describe('built-in keymap profiles', () => {
  it.each(BUILT_IN_PROFILE_IDS)('%s binds every command with no duplicate combos', (profileId) => {
    const bindings = KEYMAP_PROFILES[profileId].bindings;
    const combos = COMMAND_IDS.map((commandId) => bindings[commandId]);
    expect(combos.every((combo) => typeof combo === 'string' && combo.length > 0)).toBe(true);
    expect(new Set(combos).size).toBe(combos.length);
  });

  it('switching Studio Default → Premiere Pro changes split, snap and fit', () => {
    const diff = diffKeymaps(KEYMAP_PROFILES['studio-default'].bindings, KEYMAP_PROFILES['premiere-pro'].bindings);
    expect(diff).toEqual([
      { commandId: 'splitAtPlayhead', from: 'S', to: 'Mod+K' },
      { commandId: 'toggleSnap', from: 'N', to: 'S' },
      { commandId: 'fitTimeline', from: 'Shift+Z', to: '\\' },
    ]);
  });

  it('Final Cut Pro uses its own delete convention: Delete ripples, Shift+Delete leaves a gap', () => {
    const fcp = KEYMAP_PROFILES['final-cut-pro'].bindings;
    expect(fcp.rippleDelete).toBe('Backspace');
    expect(fcp.deleteSelected).toBe('Shift+Backspace');
    const diff = diffKeymaps(KEYMAP_PROFILES['studio-default'].bindings, fcp);
    expect(diff.map((entry) => entry.commandId)).toEqual([
      'toolSelect',
      'toolRazor',
      'splitAtPlayhead',
      'deleteSelected',
      'rippleDelete',
      'zoomIn',
      'zoomOut',
    ]);
  });
});

describe('keymap settings', () => {
  it('resolves custom bindings only when they exist', () => {
    const custom = { ...KEYMAP_PROFILES['premiere-pro'].bindings, toolRazor: 'X' };
    expect(
      resolveBindings({ activeProfileId: 'custom', customBindings: custom, customBaseProfileId: 'premiere-pro' }),
    ).toBe(custom);
    expect(
      resolveBindings({ activeProfileId: 'custom', customBindings: null, customBaseProfileId: 'final-cut-pro' }),
    ).toBe(KEYMAP_PROFILES['final-cut-pro'].bindings);
  });

  it('validates stored settings field by field', () => {
    expect(parseKeymapSettings('garbage')).toBeNull();
    expect(parseKeymapSettings({ activeProfileId: 'emacs' })).toEqual({
      activeProfileId: 'studio-default',
      customBindings: null,
      customBaseProfileId: 'studio-default',
    });
    // Custom without bindings falls back to its base profile.
    expect(
      parseKeymapSettings({ activeProfileId: 'custom', customBindings: null, customBaseProfileId: 'premiere-pro' })
        ?.activeProfileId,
    ).toBe('premiere-pro');
  });

  it('accepts unbound (null) commands but rejects incomplete maps', () => {
    const withUnbound = { ...KEYMAP_PROFILES['studio-default'].bindings, toggleSnap: null };
    expect(isKeyBindingMap(withUnbound)).toBe(true);
    const { undo: _undo, ...missingUndo } = KEYMAP_PROFILES['studio-default'].bindings;
    expect(isKeyBindingMap(missingUndo)).toBe(false);
  });
});

describe('shortcut display', () => {
  it('uses symbols on Apple platforms and words elsewhere', () => {
    expect(formatComboLabel('Mod+Shift+Z', true)).toBe('⌘⇧Z');
    expect(formatComboLabel('Mod+Shift+Z', false)).toBe('Ctrl+Shift+Z');
    expect(formatComboLabel('Alt+Backspace', true)).toBe('⌥⌫');
    expect(formatComboLabel('Alt+Backspace', false)).toBe('Alt+Backspace');
  });

  it('keeps symbol keys intact', () => {
    expect(comboToKeycaps('Mod+-', false)).toEqual(['Ctrl', '-']);
    expect(comboToKeycaps('Mod+=', true)).toEqual(['⌘', '=']);
    expect(comboToKeycaps('Shift+?', true)).toEqual(['⇧', '?']);
    expect(comboToKeycaps('\\', false)).toEqual(['\\']);
    expect(splitCombo('Mod++')).toEqual(['Mod', '+']);
  });

  it('labels arrows and unbound commands', () => {
    expect(formatComboLabel('ArrowLeft', false)).toBe('←');
    expect(formatComboLabel(null)).toBe('Unassigned');
  });
});
