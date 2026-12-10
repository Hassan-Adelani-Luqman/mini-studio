/** Editing commands shared by toolbars, keyboard shortcuts and the command palette. */
import { playback } from '../engine/runtime';
import { studioStore, type SplitOutcome } from '../store/useStudioStore';
import { showToast } from './toastStore';

export const SPLIT_FEEDBACK: Readonly<Record<Exclude<SplitOutcome, 'split'>, string>> = {
  'no-clip': 'No clip under the playhead to split.',
  'too-close-to-edge': 'Too close to a clip edge: both parts must be at least 0.5s long.',
};

/** Reports a failed split as a toast. Returns true when the split happened. */
export function reportSplit(outcome: SplitOutcome): boolean {
  if (outcome === 'split') return true;
  showToast(SPLIT_FEEDBACK[outcome], { tone: 'warning' });
  return false;
}

export function splitAtPlayhead(): boolean {
  return reportSplit(studioStore.getState().splitAt(playback.getTime()));
}
