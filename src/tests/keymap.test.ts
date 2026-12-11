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
import {
  assignBinding,
  checkBinding,
  findDuplicateBindings,
  isBrowserReserved,
  parseKeymapFile,
  serializeKeymap,
} from '../keymap/conflictDetector';
import { buildCommandLookup, decideKeyAction, type KeyRoutingContext } from '../keymap/keyRouting';
import {
  comboToKeycaps,
  formatComboLabel,
  normalizeCombo,
  normalizeKeyEvent,
  splitCombo,
} from '../keymap/normalizeKey';
import { fuzzyFilter, fuzzyScore } from '../ui/fuzzy';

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

const keyEvent = (key: string, code: string, mods: Partial<Record<'meta' | 'ctrl' | 'alt' | 'shift', boolean>> = {}) => ({
  key,
  code,
  metaKey: mods.meta ?? false,
  ctrlKey: mods.ctrl ?? false,
  altKey: mods.alt ?? false,
  shiftKey: mods.shift ?? false,
});

describe('normalizeKeyEvent', () => {
  it('maps the platform command key to Mod', () => {
    expect(normalizeKeyEvent(keyEvent('z', 'KeyZ', { meta: true, shift: true }), true)).toBe('Mod+Shift+Z');
    expect(normalizeKeyEvent(keyEvent('Z', 'KeyZ', { ctrl: true, shift: true }), false)).toBe('Mod+Shift+Z');
    expect(normalizeKeyEvent(keyEvent('k', 'KeyK', { ctrl: true }), true)).toBe('Ctrl+K');
  });

  it('treats ? as Shift+? on every layout, and symbols without their implicit Shift', () => {
    expect(normalizeKeyEvent(keyEvent('?', 'Slash', { shift: true }), false)).toBe('Shift+?');
    expect(normalizeKeyEvent(keyEvent('?', 'Minus'), false)).toBe('Shift+?');
    expect(normalizeKeyEvent(keyEvent('=', 'Equal'), false)).toBe('=');
    expect(normalizeKeyEvent(keyEvent('=', 'Digit0', { shift: true }), false)).toBe('=');
    expect(normalizeKeyEvent(keyEvent('+', 'Equal', { shift: true }), false)).toBe('+');
    expect(normalizeKeyEvent(keyEvent('\\', 'Backslash'), false)).toBe('\\');
  });

  it('follows the typed letter, falling back to the physical key for Alt and non-Latin layouts', () => {
    expect(normalizeKeyEvent(keyEvent('a', 'KeyQ'), false)).toBe('A'); // AZERTY
    expect(normalizeKeyEvent(keyEvent('∫', 'KeyB', { alt: true }), true)).toBe('Alt+B'); // ⌥B on a Mac
    expect(normalizeKeyEvent(keyEvent('и', 'KeyB'), false)).toBe('B'); // Cyrillic layout
    expect(normalizeKeyEvent(keyEvent('≠', 'Equal', { alt: true }), true)).toBe('Alt+=');
  });

  it('names special keys and folds Delete into Backspace', () => {
    expect(normalizeKeyEvent(keyEvent(' ', 'Space'), false)).toBe('Space');
    expect(normalizeKeyEvent(keyEvent('Delete', 'Delete'), false)).toBe('Backspace');
    expect(normalizeKeyEvent(keyEvent('Backspace', 'Backspace', { alt: true }), true)).toBe('Alt+Backspace');
    expect(normalizeKeyEvent(keyEvent('ArrowLeft', 'ArrowLeft', { shift: true }), false)).toBe('Shift+ArrowLeft');
    expect(normalizeKeyEvent(keyEvent('F1', 'F1'), false)).toBe('F1');
  });

  it('ignores lone modifiers', () => {
    expect(normalizeKeyEvent(keyEvent('Shift', 'ShiftLeft', { shift: true }), false)).toBeNull();
    expect(normalizeKeyEvent(keyEvent('Meta', 'MetaLeft', { meta: true }), true)).toBeNull();
  });
});

describe('normalizeCombo', () => {
  it('canonicalises order, case and synonyms', () => {
    expect(normalizeCombo('shift+mod+z')).toBe('Mod+Shift+Z');
    expect(normalizeCombo('Cmd+K')).toBe('Mod+K');
    expect(normalizeCombo('Ctrl+Shift+P')).toBe('Mod+Shift+P');
    expect(normalizeCombo('Option+Delete')).toBe('Alt+Backspace');
    expect(normalizeCombo('?')).toBe('Shift+?');
    expect(normalizeCombo('Shift+=')).toBe('=');
  });

  it('rejects combos without a key', () => {
    expect(normalizeCombo('Mod+Shift')).toBeNull();
    expect(normalizeCombo('')).toBeNull();
    expect(normalizeCombo('Hyper+K')).toBeNull();
  });

  it('keeps every built-in binding canonical', () => {
    for (const profileId of BUILT_IN_PROFILE_IDS) {
      for (const combo of Object.values(KEYMAP_PROFILES[profileId].bindings)) {
        if (combo) expect(normalizeCombo(combo)).toBe(combo);
      }
    }
  });
});

describe('conflict detection', () => {
  const studio = KEYMAP_PROFILES['studio-default'].bindings;

  it('flags browser-reserved combos', () => {
    expect(isBrowserReserved('Mod+W')).toBe(true);
    expect(isBrowserReserved('cmd+shift+t')).toBe(true);
    expect(isBrowserReserved('Mod+K')).toBe(false);
    expect(checkBinding(studio, 'toolRazor', 'Mod+R')).toEqual({ kind: 'reserved', combo: 'Mod+R' });
  });

  it('reports which command already owns a combo', () => {
    expect(checkBinding(studio, 'toolRazor', 'V')).toEqual({ kind: 'conflict', combo: 'V', owner: 'toolSelect' });
    expect(checkBinding(studio, 'toolRazor', 'C')).toEqual({ kind: 'unchanged' });
    expect(checkBinding(studio, 'toolRazor', 'X')).toEqual({ kind: 'ok', combo: 'X' });
  });

  it('swap trades bindings and override unbinds the previous owner, never duplicating', () => {
    const swapped = assignBinding(studio, 'toolRazor', 'V', 'swap');
    expect(swapped.toolRazor).toBe('V');
    expect(swapped.toolSelect).toBe('C');
    const overridden = assignBinding(studio, 'toolRazor', 'V', 'override');
    expect(overridden.toolRazor).toBe('V');
    expect(overridden.toolSelect).toBeNull();
    expect(findDuplicateBindings(swapped)).toEqual([]);
    expect(findDuplicateBindings(overridden)).toEqual([]);
  });

  it('round-trips keymap files and rejects bad ones with a reason', () => {
    const custom = assignBinding(studio, 'toolRazor', 'X');
    const parsed = parseKeymapFile(JSON.parse(serializeKeymap(custom, 'studio-default')) as unknown);
    expect(parsed).toEqual({ ok: true, bindings: custom, baseProfileId: 'studio-default' });

    const partial = parseKeymapFile({ baseProfile: 'final-cut-pro', bindings: { toolRazor: 'cmd+shift+x' } });
    expect(partial.ok && partial.bindings.toolRazor).toBe('Mod+Shift+X');
    expect(partial.ok && partial.bindings.toolSelect).toBe('A');

    expect(parseKeymapFile({ bindings: { undo: 'Mod+W' } })).toMatchObject({ ok: false });
    expect(parseKeymapFile({ bindings: { toolRazor: 'V' } })).toMatchObject({ ok: false });
    expect(parseKeymapFile('nope')).toMatchObject({ ok: false });
  });
});

describe('key routing', () => {
  const lookup = buildCommandLookup(KEYMAP_PROFILES['studio-default'].bindings);
  const press = (key: string, code: string, mods = {}, repeat = false) => ({ ...keyEvent(key, code, mods), repeat });
  const context = (overrides: Partial<KeyRoutingContext> = {}): KeyRoutingContext => ({
    focus: 'other',
    modalOpen: false,
    recording: false,
    ...overrides,
  });

  it('runs bound commands', () => {
    expect(decideKeyAction(press(' ', 'Space'), lookup, context(), false)).toEqual({
      kind: 'command',
      commandId: 'playPause',
      combo: 'Space',
    });
    expect(decideKeyAction(press('F1', 'F1'), lookup, context(), false)).toMatchObject({ commandId: 'openCommandPalette' });
  });

  it('never fires shortcuts while typing, except Escape and the command palette', () => {
    const typing = context({ focus: 'text' });
    for (const [key, code] of [['b', 'KeyB'], ['c', 'KeyC'], [' ', 'Space'], ['Backspace', 'Backspace']] as const) {
      expect(decideKeyAction(press(key, code), lookup, typing, false)).toEqual({ kind: 'ignore' });
    }
    expect(decideKeyAction(press('z', 'KeyZ', { ctrl: true }), lookup, typing, false)).toEqual({ kind: 'ignore' });
    expect(decideKeyAction(press('Escape', 'Escape'), lookup, typing, false)).toEqual({ kind: 'blur' });
    expect(decideKeyAction(press('P', 'KeyP', { ctrl: true, shift: true }), lookup, typing, false)).toMatchObject({
      commandId: 'openCommandPalette',
    });
  });

  it('leaves arrows to a focused slider and Space to a focused button', () => {
    expect(decideKeyAction(press('ArrowLeft', 'ArrowLeft'), lookup, context({ focus: 'range' }), false)).toEqual({ kind: 'ignore' });
    expect(decideKeyAction(press(' ', 'Space'), lookup, context({ focus: 'range' }), false)).toMatchObject({ kind: 'command' });
    expect(decideKeyAction(press(' ', 'Space'), lookup, context({ focus: 'activatable' }), false)).toEqual({ kind: 'ignore' });
  });

  it('suspends shortcuts while recording or under a modal', () => {
    expect(decideKeyAction(press('v', 'KeyV'), lookup, context({ recording: true }), false)).toEqual({ kind: 'ignore' });
    expect(decideKeyAction(press('v', 'KeyV'), lookup, context({ modalOpen: true }), false)).toEqual({ kind: 'ignore' });
    expect(decideKeyAction(press('?', 'Slash', { shift: true }), lookup, context({ modalOpen: true }), false)).toMatchObject({
      commandId: 'openKeymapModal',
    });
  });

  it('ignores auto-repeat except for stepping, zooming and undo', () => {
    expect(decideKeyAction(press(' ', 'Space', {}, true), lookup, context(), false)).toEqual({ kind: 'swallow' });
    expect(decideKeyAction(press('ArrowRight', 'ArrowRight', {}, true), lookup, context(), false)).toMatchObject({
      commandId: 'stepForwardFrame',
    });
  });

  it('Escape with nothing bound clears the selection', () => {
    expect(decideKeyAction(press('Escape', 'Escape'), lookup, context(), false)).toEqual({ kind: 'escape' });
  });

  it('lets a user binding take over an alias combo', () => {
    const custom = buildCommandLookup({ ...KEYMAP_PROFILES['studio-default'].bindings, fitTimeline: 'F1' });
    expect(custom.get('F1')).toBe('fitTimeline');
  });
});

describe('fuzzy search', () => {
  it('ranks exact and word-start matches first', () => {
    const items = ['Split Clip at Playhead', 'Toggle Magnetic Snapping', 'Shuttle Pause', 'Step Back 1 Frame'];
    expect(fuzzyFilter(items, 'split', (item) => item)[0]).toBe('Split Clip at Playhead');
    expect(fuzzyFilter(items, 'snap', (item) => item)[0]).toBe('Toggle Magnetic Snapping');
    expect(fuzzyFilter(items, 'scp', (item) => item)).toContain('Split Clip at Playhead');
    expect(fuzzyFilter(items, 'zzz', (item) => item)).toEqual([]);
    expect(fuzzyScore('', 'anything')).toBe(0);
  });
});
