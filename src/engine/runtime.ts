/**
 * App-wide engine singletons, wired to the studio store.
 *
 * Kept outside React so the render loop can run without React re-rendering, and so non-React
 * code (keyboard shortcuts, export) can drive playback directly.
 */
import { studioStore, type StudioStoreApi } from '../store/useStudioStore';
import { getTimelineDuration } from '../utils/timelineMath';
import { MediaManager } from './mediaManager';
import { PlaybackController } from './playbackController';
import { RenderEngine } from './renderEngine';

function forcedCanvasRenderer(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('renderer') === 'canvas';
  } catch {
    return false;
  }
}

export const playback = new PlaybackController({
  getDuration: () => getTimelineDuration(studioStore.getState().doc),
  getLoop: () => studioStore.getState().loopEnabled,
});

export const mediaManager = new MediaManager();

export const renderEngine = new RenderEngine({
  store: studioStore,
  playback,
  media: mediaManager,
  forceCanvas: forcedCanvasRenderer(),
});

const unsubscribeSettle = playback.onSettle((time) => studioStore.getState().setLastSyncedTime(time));
const unsubscribeStore = studioStore.subscribe((state, previous) => {
  if (state.doc !== previous.doc) playback.clampToDuration();
});

declare global {
  interface Window {
    /** Development-only handle for debugging and automated browser checks. */
    __miniStudio?: {
      store: StudioStoreApi;
      playback: PlaybackController;
      renderEngine: RenderEngine;
      mediaManager: MediaManager;
    };
  }
}

if (import.meta.env.DEV) {
  window.__miniStudio = { store: studioStore, playback, renderEngine, mediaManager };
}

import.meta.hot?.dispose(() => {
  unsubscribeSettle();
  unsubscribeStore();
  renderEngine.unmount();
  playback.dispose();
  mediaManager.dispose();
});
