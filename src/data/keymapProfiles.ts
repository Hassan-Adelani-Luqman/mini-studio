/**
 * Command catalog and built-in keymap profiles (PROJECT_SPEC FR-6.2).
 *
 * Combos use canonical tokens: modifiers in the order Mod, Alt, Shift, then one key, e.g.
 * `Mod+Shift+Z`, `Shift+Backspace`, `Shift+?`. `Mod` is ⌘ on macOS and Ctrl elsewhere.
 */
import type {
  BuiltInKeymapProfileId,
  CommandId,
  KeyBindingMap,
  KeymapProfileId,
  KeymapSettings,
} from '../types/studio';
import { isRecord } from '../utils/guards';

export type CommandCategory = 'Playback' | 'Tools' | 'Editing' | 'Timeline' | 'View' | 'History' | 'App';

export interface CommandMeta {
  id: CommandId;
  label: string;
  category: CommandCategory;
}

/** Every command, in the order the keymap table and command palette list them. */
export const COMMANDS: readonly CommandMeta[] = [
  { id: 'playPause', label: 'Play / Pause', category: 'Playback' },
  { id: 'shuttleReverse', label: 'Shuttle Reverse', category: 'Playback' },
  { id: 'shuttlePause', label: 'Shuttle Pause', category: 'Playback' },
  { id: 'shuttleForward', label: 'Shuttle Forward', category: 'Playback' },
  { id: 'stepBackFrame', label: 'Step Back 1 Frame', category: 'Playback' },
  { id: 'stepForwardFrame', label: 'Step Forward 1 Frame', category: 'Playback' },
  { id: 'toolSelect', label: 'Selection Tool', category: 'Tools' },
  { id: 'toolRazor', label: 'Razor / Blade Tool', category: 'Tools' },
  { id: 'splitAtPlayhead', label: 'Split Clip at Playhead', category: 'Editing' },
  { id: 'toggleSnap', label: 'Toggle Magnetic Snapping', category: 'Timeline' },
  { id: 'deleteSelected', label: 'Delete Selected', category: 'Editing' },
  { id: 'rippleDelete', label: 'Ripple Delete Clip', category: 'Editing' },
  { id: 'zoomIn', label: 'Zoom Timeline In', category: 'Timeline' },
  { id: 'zoomOut', label: 'Zoom Timeline Out', category: 'Timeline' },
  { id: 'fitTimeline', label: 'Fit Timeline to View', category: 'Timeline' },
  { id: 'toggleBeforeAfter', label: 'Toggle Raw / Graded Split', category: 'View' },
  { id: 'undo', label: 'Undo', category: 'History' },
  { id: 'redo', label: 'Redo', category: 'History' },
  { id: 'openCommandPalette', label: 'Command Palette', category: 'App' },
  { id: 'openKeymapModal', label: 'Keymap Settings & Migration', category: 'App' },
];

export const COMMAND_IDS: readonly CommandId[] = COMMANDS.map((command) => command.id);

const COMMAND_LABELS = Object.fromEntries(
  COMMANDS.map((command) => [command.id, command.label]),
) as Record<CommandId, string>;

export function getCommandLabel(commandId: CommandId): string {
  return COMMAND_LABELS[commandId];
}

export interface KeymapProfile {
  id: BuiltInKeymapProfileId;
  name: string;
  /** Combos in braces, e.g. `{Mod+K}`, are rendered in the viewer's platform keys. */
  description: string;
  bindings: Readonly<KeyBindingMap>;
}

/** Bindings every profile shares; each profile overrides what differs. */
const SHARED_BINDINGS: KeyBindingMap = {
  playPause: 'Space',
  shuttleReverse: 'J',
  shuttlePause: 'K',
  shuttleForward: 'L',
  stepBackFrame: 'ArrowLeft',
  stepForwardFrame: 'ArrowRight',
  toolSelect: 'V',
  toolRazor: 'C',
  splitAtPlayhead: 'S',
  toggleSnap: 'N',
  deleteSelected: 'Backspace',
  rippleDelete: 'Shift+Backspace',
  zoomIn: '=',
  zoomOut: '-',
  fitTimeline: 'Shift+Z',
  toggleBeforeAfter: 'Shift+B',
  undo: 'Mod+Z',
  redo: 'Mod+Shift+Z',
  openCommandPalette: 'Mod+Shift+P',
  openKeymapModal: 'Shift+?',
};

export const KEYMAP_PROFILES: Readonly<Record<BuiltInKeymapProfileId, KeymapProfile>> = {
  'studio-default': {
    id: 'studio-default',
    name: 'Studio Default',
    description: 'Single-key edits tuned for fast, mouse-light work.',
    bindings: Object.freeze({ ...SHARED_BINDINGS }),
  },
  'premiere-pro': {
    id: 'premiere-pro',
    name: 'Premiere Pro',
    description: 'Familiar muscle memory for Premiere editors: {Mod+K} to cut, {S} to snap.',
    bindings: Object.freeze({
      ...SHARED_BINDINGS,
      splitAtPlayhead: 'Mod+K',
      toggleSnap: 'S',
      fitTimeline: '\\',
    }),
  },
  'final-cut-pro': {
    id: 'final-cut-pro',
    name: 'Final Cut Pro',
    description: 'Final Cut conventions: {A} / {B} tools, {Mod+B} to blade, Delete closes the gap.',
    bindings: Object.freeze({
      ...SHARED_BINDINGS,
      toolSelect: 'A',
      toolRazor: 'B',
      splitAtPlayhead: 'Mod+B',
      // In Final Cut Pro, Delete ripples and Shift+Delete leaves a gap.
      deleteSelected: 'Shift+Backspace',
      rippleDelete: 'Backspace',
      zoomIn: 'Mod+=',
      zoomOut: 'Mod+-',
    }),
  },
};

export const BUILT_IN_PROFILE_IDS: readonly BuiltInKeymapProfileId[] = [
  'studio-default',
  'premiere-pro',
  'final-cut-pro',
];

export function getProfileName(profileId: KeymapProfileId): string {
  return profileId === 'custom' ? 'Custom' : KEYMAP_PROFILES[profileId].name;
}

export function isBuiltInProfileId(value: unknown): value is BuiltInKeymapProfileId {
  return typeof value === 'string' && (BUILT_IN_PROFILE_IDS as readonly string[]).includes(value);
}

export function isKeymapProfileId(value: unknown): value is KeymapProfileId {
  return value === 'custom' || isBuiltInProfileId(value);
}

export const DEFAULT_KEYMAP_SETTINGS: KeymapSettings = {
  activeProfileId: 'studio-default',
  customBindings: null,
  customBaseProfileId: 'studio-default',
};

/** The bindings in force. Returns stable references, so it is safe as a store selector. */
export function resolveBindings(settings: KeymapSettings): Readonly<KeyBindingMap> {
  if (settings.activeProfileId === 'custom') {
    return settings.customBindings ?? KEYMAP_PROFILES[settings.customBaseProfileId].bindings;
  }
  return KEYMAP_PROFILES[settings.activeProfileId].bindings;
}

export interface KeymapDiffEntry {
  commandId: CommandId;
  from: string | null;
  to: string | null;
}

/** Commands whose binding differs between two keymaps, in catalog order. */
export function diffKeymaps(
  from: Readonly<KeyBindingMap>,
  to: Readonly<KeyBindingMap>,
): KeymapDiffEntry[] {
  return COMMAND_IDS.filter((commandId) => from[commandId] !== to[commandId]).map((commandId) => ({
    commandId,
    from: from[commandId],
    to: to[commandId],
  }));
}

/** True when `value` maps every command to a string or null (stored / imported keymaps). */
export function isKeyBindingMap(value: unknown): value is KeyBindingMap {
  if (!isRecord(value)) return false;
  return COMMAND_IDS.every((commandId) => {
    const combo = value[commandId];
    return combo === null || (typeof combo === 'string' && combo.length > 0);
  });
}

/** Copies only known commands, dropping any extra keys from stored or imported data. */
function copyBindings(source: Readonly<KeyBindingMap>): KeyBindingMap {
  const copy = { ...KEYMAP_PROFILES['studio-default'].bindings };
  for (const commandId of COMMAND_IDS) copy[commandId] = source[commandId];
  return copy;
}

/** Validates persisted keymap settings, falling back field by field to defaults. */
export function parseKeymapSettings(value: unknown): KeymapSettings | null {
  if (!isRecord(value)) return null;
  const customBaseProfileId = isBuiltInProfileId(value.customBaseProfileId)
    ? value.customBaseProfileId
    : DEFAULT_KEYMAP_SETTINGS.customBaseProfileId;
  const customBindings = isKeyBindingMap(value.customBindings)
    ? copyBindings(value.customBindings)
    : null;
  let activeProfileId = isKeymapProfileId(value.activeProfileId)
    ? value.activeProfileId
    : DEFAULT_KEYMAP_SETTINGS.activeProfileId;
  if (activeProfileId === 'custom' && !customBindings) activeProfileId = customBaseProfileId;
  return { activeProfileId, customBindings, customBaseProfileId };
}
