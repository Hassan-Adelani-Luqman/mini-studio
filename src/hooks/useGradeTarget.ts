import { studioStore, useStudioStore, type StudioState } from '../store/useStudioStore';
import type { TimelineClip } from '../types/studio';
import { findClipAtTime } from '../utils/timelineMath';

function selectGradeTarget(state: StudioState): { clip: TimelineClip; viaSelection: boolean } | null {
  if (state.selection.type === 'clip') {
    const selected = state.doc.clips.find((clip) => clip.id === state.selection.id);
    if (selected) return { clip: selected, viaSelection: true };
  }
  const underPlayhead = findClipAtTime(state.doc.clips, state.lastSyncedTime);
  return underPlayhead ? { clip: underPlayhead, viaSelection: false } : null;
}

/** The clip the Color panel edits: the selected clip, else the clip under the (settled) playhead. */
export function useGradeTargetClip(): TimelineClip | null {
  return useStudioStore((state) => selectGradeTarget(state)?.clip ?? null);
}

/** Whether the grade target comes from the selection (true) or the playhead (false). */
export function useGradeTargetIsSelected(): boolean {
  return useStudioStore((state) => selectGradeTarget(state)?.viaSelection ?? false);
}

export function getGradeTargetClip(): TimelineClip | null {
  return selectGradeTarget(studioStore.getState())?.clip ?? null;
}
