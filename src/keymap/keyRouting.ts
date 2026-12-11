/**
 * Decides what a key press does (PROJECT_SPEC NFR-2 / §9): run a command, blur a text field,
 * clear the selection, swallow a repeat, or leave the key alone. Pure and DOM-free so the rules
 * are unit-tested; the global listener feeds it the event and a description of its target.
 */
import type { CommandId, KeyBindingMap } from '../types/studio';
import { normalizeKeyEvent, type KeyEventLike } from './normalizeKey';

/** What kind of element has focus, as far as shortcuts are concerned. */
export type FocusKind = 'text' | 'range' | 'activatable' | 'other';

export interface KeyRoutingContext {
  focus: FocusKind;
  /** A modal (keymap editor, command palette, export) is open and handles its own keys. */
  modalOpen: boolean;
  /** The keybind recorder is capturing: nothing else may react. */
  recording: boolean;
}

export type KeyDecision =
  | { kind: 'ignore' }
  | { kind: 'swallow' }
  | { kind: 'blur' }
  | { kind: 'escape' }
  | { kind: 'command'; commandId: CommandId; combo: string };

/** Hidden extra shortcuts that always work (unless the user binds the combo to something else). */
export const COMMAND_ALIASES: readonly { combo: string; commandId: CommandId }[] = [
  // Firefox keeps Ctrl+Shift+P (private window), so the palette also opens with F1.
  { combo: 'F1', commandId: 'openCommandPalette' },
];

/** Commands that keep firing while a key is held. Everything else ignores auto-repeat. */
const REPEATABLE: ReadonlySet<CommandId> = new Set([
  'stepBackFrame',
  'stepForwardFrame',
  'zoomIn',
  'zoomOut',
  'undo',
  'redo',
]);

/** Commands that still work while a modal is open (they toggle modals). */
const MODAL_COMMANDS: ReadonlySet<CommandId> = new Set(['openCommandPalette', 'openKeymapModal']);

const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/** combo → command for the active bindings, plus aliases that aren't taken. */
export function buildCommandLookup(bindings: Readonly<KeyBindingMap>): Map<string, CommandId> {
  const lookup = new Map<string, CommandId>();
  for (const alias of COMMAND_ALIASES) lookup.set(alias.combo, alias.commandId);
  for (const [commandId, combo] of Object.entries(bindings) as [CommandId, string | null][]) {
    if (combo) lookup.set(combo, commandId);
  }
  return lookup;
}

export function decideKeyAction(
  event: KeyEventLike & { repeat: boolean },
  lookup: ReadonlyMap<string, CommandId>,
  context: KeyRoutingContext,
  apple?: boolean,
): KeyDecision {
  if (context.recording) return { kind: 'ignore' };
  const combo = normalizeKeyEvent(event, apple);
  if (!combo) return { kind: 'ignore' };
  const commandId = lookup.get(combo);

  // Typing is sacred: only Escape (leave the field) and the command palette get through.
  if (context.focus === 'text') {
    if (combo === 'Escape') return { kind: 'blur' };
    if (commandId === 'openCommandPalette') return { kind: 'command', commandId, combo };
    return { kind: 'ignore' };
  }
  if (context.modalOpen) {
    return commandId && MODAL_COMMANDS.has(commandId) ? { kind: 'command', commandId, combo } : { kind: 'ignore' };
  }
  if (!commandId) return combo === 'Escape' ? { kind: 'escape' } : { kind: 'ignore' };

  // A focused slider keeps its arrow keys; a focused button keeps Space / Enter.
  const key = combo.split('+').pop() ?? '';
  if (context.focus === 'range' && combo === key && SLIDER_KEYS.has(key)) return { kind: 'ignore' };
  if (context.focus === 'activatable' && (combo === 'Space' || combo === 'Enter')) return { kind: 'ignore' };

  if (event.repeat && !REPEATABLE.has(commandId)) return { kind: 'swallow' };
  return { kind: 'command', commandId, combo };
}

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'time']);

/** Classifies the focused element for routing (text fields, sliders, buttons, anything else). */
export function classifyFocus(target: EventTarget | null): FocusKind {
  if (!(target instanceof HTMLElement)) return 'other';
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return 'text';
  }
  if (target instanceof HTMLInputElement) {
    if (target.type === 'range') return 'range';
    if (TEXT_INPUT_TYPES.has(target.type)) return 'text';
    return 'activatable';
  }
  const role = target.getAttribute('role');
  if (role === 'slider') return 'range';
  if (target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement) return 'activatable';
  if (role && ['button', 'tab', 'menuitem', 'menuitemradio', 'option', 'radio', 'checkbox', 'switch'].includes(role)) {
    return 'activatable';
  }
  return 'other';
}
