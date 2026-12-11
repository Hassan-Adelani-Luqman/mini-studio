/**
 * Executes keymap commands. Shared by the global keyboard handler and the command palette, so a
 * command behaves the same however it is triggered.
 */
import { playback } from '../engine/runtime';
import { selectCanRedo, selectCanUndo, studioStore } from '../store/useStudioStore';
import type { CommandId } from '../types/studio';
import { splitAtPlayhead } from '../ui/editActions';
import { fitTimelineToView } from '../ui/timelineViewport';

export interface CommandResult {
  /** Extra state for the keystroke HUD, e.g. "Off", "2×", "Nothing to undo". */
  detail?: string;
}

function toggleModal(modal: 'commandPalette' | 'keymap'): void {
  const store = studioStore.getState();
  if (store.activeModal === modal) store.closeModal();
  else store.openModal(modal);
}

export function executeCommand(commandId: CommandId): CommandResult {
  const store = studioStore.getState();
  switch (commandId) {
    case 'playPause':
      playback.toggle();
      return { detail: playback.getState().isPlaying ? 'Playing' : 'Paused' };
    case 'shuttleReverse':
    case 'shuttleForward': {
      if (commandId === 'shuttleReverse') playback.shuttleReverse();
      else playback.shuttleForward();
      const { isPlaying, speed } = playback.getState();
      return { detail: isPlaying ? `${speed < 0 ? '◀ ' : ''}${Math.abs(speed)}×` : 'Stopped' };
    }
    case 'shuttlePause':
      playback.shuttlePause();
      return {};
    case 'stepBackFrame':
      playback.stepFrames(-1);
      return {};
    case 'stepForwardFrame':
      playback.stepFrames(1);
      return {};
    case 'toolSelect':
      store.setActiveTool('select');
      return {};
    case 'toolRazor':
      store.setActiveTool('razor');
      return {};
    case 'splitAtPlayhead':
      return splitAtPlayhead() ? {} : { detail: 'Nothing to split' };
    case 'toggleSnap':
      store.toggleSnap();
      return { detail: studioStore.getState().snapEnabled ? 'On' : 'Off' };
    case 'deleteSelected':
    case 'rippleDelete':
      return store.deleteSelection({ ripple: commandId === 'rippleDelete' }) ? {} : { detail: 'Nothing selected' };
    case 'zoomIn':
      store.zoomStep(1);
      return {};
    case 'zoomOut':
      store.zoomStep(-1);
      return {};
    case 'fitTimeline':
      fitTimelineToView();
      return {};
    case 'toggleBeforeAfter':
      store.toggleBeforeAfter();
      return { detail: studioStore.getState().beforeAfter.enabled ? 'On' : 'Off' };
    case 'undo':
      if (!selectCanUndo(store)) return { detail: 'Nothing to undo' };
      store.undo();
      return {};
    case 'redo':
      if (!selectCanRedo(store)) return { detail: 'Nothing to redo' };
      store.redo();
      return {};
    case 'openCommandPalette':
      toggleModal('commandPalette');
      return {};
    case 'openKeymapModal':
      toggleModal('keymap');
      return {};
  }
}
