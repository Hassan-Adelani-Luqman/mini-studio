import { RotateCcw } from 'lucide-react';
import { playback } from '../../engine/runtime';
import { useStudioStore } from '../../store/useStudioStore';
import { fitTimelineToView } from '../../ui/timelineViewport';
import { showToast } from '../../ui/toastStore';
import { PanelButton } from '../ui/PanelParts';
import { Modal } from '../ui/Modal';

/** Confirms "Reset Demo Project": the timeline and undo history go; preferences stay. */
export function ResetDemoDialog() {
  const closeModal = useStudioStore((state) => state.closeModal);
  const resetDemoProject = useStudioStore((state) => state.resetDemoProject);

  const reset = () => {
    playback.pause();
    resetDemoProject();
    playback.jumpToStart();
    fitTimelineToView();
    showToast('Demo project restored.', { tone: 'success' });
  };

  return (
    <Modal labelledBy="reset-demo-title" onClose={closeModal} className="w-full max-w-[400px]">
      <div className="p-5">
        <div className="mb-3 grid size-9 place-items-center rounded-full bg-danger/10 text-danger">
          <RotateCcw size={16} strokeWidth={1.75} />
        </div>
        <h2 id="reset-demo-title" className="text-sm font-semibold text-ink">
          Reset the demo project?
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-ink-subtle">
          This restores the original three-clip timeline and clears undo history and imported media.
          Your keymaps and saved looks are kept.
        </p>
      </div>
      <div className="flex justify-end gap-2 border-t border-line bg-app/40 px-5 py-3">
        <PanelButton tone="ghost" onClick={closeModal} data-autofocus>
          Cancel
        </PanelButton>
        <PanelButton tone="primary" onClick={reset}>
          Reset Demo
        </PanelButton>
      </div>
    </Modal>
  );
}
