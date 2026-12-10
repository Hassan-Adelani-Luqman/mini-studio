import { formatComboLabel } from '../keymap/normalizeKey';
import { selectActiveBindings, useStudioStore } from '../store/useStudioStore';
import type { CommandId } from '../types/studio';

/** The active keymap's shortcut for a command, formatted for display (null when unbound). */
export function useShortcutLabel(commandId: CommandId): string | null {
  const combo = useStudioStore((state) => selectActiveBindings(state)[commandId]);
  return combo ? formatComboLabel(combo) : null;
}
