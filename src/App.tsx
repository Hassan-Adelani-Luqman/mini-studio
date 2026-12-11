import { useEffect } from 'react';
import { HeaderBar } from './components/HeaderBar';
import { LeftSidebar } from './components/Inspector/LeftSidebar';
import { CommandPalette } from './components/Modals/CommandPalette';
import { KeymapModal } from './components/Modals/KeymapModal';
import { ResetDemoDialog } from './components/Modals/ResetDemoDialog';
import { TimelinePanel } from './components/Timeline/TimelinePanel';
import { Toaster } from './components/ui/Toaster';
import { PreviewViewport } from './components/Viewport/PreviewViewport';
import { TransportBar } from './components/Viewport/TransportBar';
import { useGlobalKeymap } from './keymap/useGlobalKeymap';
import { useStudioStore } from './store/useStudioStore';
import { showToast } from './ui/toastStore';

/** Four-zone NLE shell (PROJECT_SPEC §6.2): header, inspector, preview + transport, timeline. */
export function App() {
  const activeModal = useStudioStore((state) => state.activeModal);
  const closeModal = useStudioStore((state) => state.closeModal);
  useGlobalKeymap();

  useEffect(() => {
    // A file dropped outside a drop zone would otherwise replace the app with the video.
    const block = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    };
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => {
      window.removeEventListener('dragover', block);
      window.removeEventListener('drop', block);
    };
  }, []);

  // Placeholder until the export pipeline lands: explain instead of opening an empty dialog.
  useEffect(() => {
    if (activeModal !== 'export') return;
    closeModal();
    showToast('PNG snapshot and WebM export arrive in the next build phase.');
  }, [activeModal, closeModal]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-app text-ink select-none">
      <HeaderBar />
      <main className="flex min-h-0 flex-1">
        <LeftSidebar />
        <section className="flex min-w-0 flex-1 flex-col bg-viewport" aria-label="Preview">
          <PreviewViewport />
          <TransportBar />
        </section>
      </main>
      <TimelinePanel />
      <Toaster />
      {activeModal === 'keymap' ? <KeymapModal /> : null}
      {activeModal === 'commandPalette' ? <CommandPalette /> : null}
      {activeModal === 'resetDemo' ? <ResetDemoDialog /> : null}
    </div>
  );
}
