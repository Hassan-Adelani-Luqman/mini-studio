/**
 * Global keyboard shortcuts (PROJECT_SPEC FR-6, NFR-2). One window listener in the bubble phase,
 * so components that handle a key themselves (sliders, the divider, modals) can stop it first.
 * Routing rules live in keyRouting.ts; execution in commands.ts.
 */
import { useEffect } from 'react';
import { getCommandLabel, getProfileName } from '../data/keymapProfiles';
import { selectActiveBindings, studioStore } from '../store/useStudioStore';
import type { CommandId, KeyBindingMap } from '../types/studio';
import { showHud } from '../ui/hudStore';
import { executeCommand } from './commands';
import { buildCommandLookup, classifyFocus, decideKeyAction } from './keyRouting';
import { comboToKeycaps } from './normalizeKey';
import { isRecordingKeybind } from './recorderState';

/** Opening a modal covers the preview, so the HUD would be hidden anyway. */
const NO_HUD: ReadonlySet<CommandId> = new Set(['openCommandPalette', 'openKeymapModal']);

let cachedBindings: Readonly<KeyBindingMap> | null = null;
let cachedLookup = new Map<string, CommandId>();

function lookupFor(bindings: Readonly<KeyBindingMap>): Map<string, CommandId> {
  if (bindings !== cachedBindings) {
    cachedBindings = bindings;
    cachedLookup = buildCommandLookup(bindings);
  }
  return cachedLookup;
}

export function handleGlobalKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.isComposing) return;
  const state = studioStore.getState();
  const decision = decideKeyAction(event, lookupFor(selectActiveBindings(state)), {
    focus: classifyFocus(document.activeElement),
    modalOpen: state.activeModal !== null,
    recording: isRecordingKeybind(),
  });

  switch (decision.kind) {
    case 'ignore':
      return;
    case 'swallow':
      event.preventDefault();
      return;
    case 'blur':
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      return;
    case 'escape':
      state.clearSelection();
      return;
    case 'command': {
      event.preventDefault();
      const result = executeCommand(decision.commandId);
      const latest = studioStore.getState();
      if (latest.hudEnabled && !NO_HUD.has(decision.commandId)) {
        showHud({
          keycaps: comboToKeycaps(decision.combo),
          label: getCommandLabel(decision.commandId),
          detail: result.detail,
          profile: getProfileName(latest.keymap.activeProfileId),
        });
      }
    }
  }
}

export function useGlobalKeymap(): void {
  useEffect(() => {
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);
}
