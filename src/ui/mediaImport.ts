/** Importing local video files into the media bin (and optionally onto the timeline). */
import { create } from 'zustand';
import { MediaImportError, importLocalVideo, isAcceptedVideoFile } from '../engine/mediaManager';
import { studioStore } from '../store/useStudioStore';
import { createId } from '../utils/id';
import { formatSeconds } from '../utils/timecode';
import { showToast } from './toastStore';

interface ImportState {
  /** Names of files currently being read. */
  pending: string[];
}

export const useImportStore = create<ImportState>()(() => ({ pending: [] }));

function setPending(update: (pending: string[]) => string[]): void {
  useImportStore.setState((state) => ({ pending: update(state.pending) }));
}

export interface ImportOptions {
  /** Also place each imported video on the video track. */
  addToTimeline?: boolean;
  /** Where to place it (drop position); appended to the track end when omitted. */
  atTime?: number;
}

export async function importVideoFiles(files: Iterable<File>, options: ImportOptions = {}): Promise<void> {
  let atTime = options.atTime;
  for (const file of files) {
    if (!isAcceptedVideoFile(file)) {
      showToast(`“${file.name}” isn't a video Mini Studio can import (MP4, WebM or MOV).`, { tone: 'warning' });
      continue;
    }
    setPending((pending) => [...pending, file.name]);
    try {
      const asset = await importLocalVideo(file, createId('asset'));
      const store = studioStore.getState();
      store.addAsset(asset);
      if (options.addToTimeline) {
        const clipId = studioStore.getState().addClipFromAsset(asset.id, atTime);
        const clip = studioStore.getState().doc.clips.find((item) => item.id === clipId);
        // Several files dropped together line up one after another.
        if (clip && atTime !== undefined) atTime = clip.startTime + clip.duration;
      }
      showToast(`Imported “${asset.name}” (${formatSeconds(asset.duration)}).`, { tone: 'success' });
    } catch (error) {
      showToast(
        error instanceof MediaImportError ? `“${file.name}”: ${error.message}` : `“${file.name}” couldn't be imported.`,
        { tone: 'warning', durationMs: 5000 },
      );
    } finally {
      setPending((pending) => {
        const index = pending.indexOf(file.name);
        return index === -1 ? pending : [...pending.slice(0, index), ...pending.slice(index + 1)];
      });
    }
  }
}
