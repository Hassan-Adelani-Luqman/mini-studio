/** Keymap switching with feedback: the switch toast and the diff the modal opens with. */
import { create } from 'zustand';
import { diffKeymaps, getProfileName } from '../data/keymapProfiles';
import { selectActiveBindings, studioStore } from '../store/useStudioStore';
import type { KeyBindingMap, KeymapProfileId } from '../types/studio';
import { showToast } from './toastStore';

export interface KeymapComparison {
  name: string;
  bindings: Readonly<KeyBindingMap>;
}

interface KeymapUiState {
  /** Keymap the modal compares against when it opens (set only by "View Diff"). */
  diffFrom: KeymapComparison | null;
}

export const useKeymapUi = create<KeymapUiState>()(() => ({ diffFrom: null }));

export function openKeymapModal(diffFrom: KeymapComparison | null = null): void {
  useKeymapUi.setState({ diffFrom });
  studioStore.getState().dismissWelcome();
  studioStore.getState().openModal('keymap');
}

/**
 * Switches profile immediately and reports how many shortcuts changed, with a "View Diff" action.
 * Returns the keymap that was active before (for the modal's own comparison), or null if unchanged.
 */
export function switchKeymapProfile(
  profileId: KeymapProfileId,
  options: { toast?: boolean } = {},
): KeymapComparison | null {
  const store = studioStore.getState();
  if (profileId === store.keymap.activeProfileId) return null;
  const previous: KeymapComparison = {
    name: getProfileName(store.keymap.activeProfileId),
    bindings: selectActiveBindings(store),
  };
  store.setKeymapProfile(profileId);
  store.dismissWelcome();
  const after = studioStore.getState();
  if (after.keymap.activeProfileId !== profileId) return null;
  const changed = diffKeymaps(previous.bindings, selectActiveBindings(after)).length;
  if (options.toast ?? true) {
    showToast(
      `Switched to ${getProfileName(profileId)} keymap — ${changed} shortcut${changed === 1 ? '' : 's'} updated`,
      { tone: 'success', durationMs: 5000, action: { label: 'View Diff', run: () => openKeymapModal(previous) } },
    );
  }
  return previous;
}
