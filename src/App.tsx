import { useEffect } from 'react';
import { HeaderBar } from './components/HeaderBar';
import { LeftSidebar } from './components/Inspector/LeftSidebar';
import { CommandPalette } from './components/Modals/CommandPalette';
import { ExportModal } from './components/Modals/ExportModal';
import { KeymapModal } from './components/Modals/KeymapModal';
import { ResetDemoDialog } from './components/Modals/ResetDemoDialog';
import { SmallScreenNotice } from './components/SmallScreenNotice';
import { TimelinePanel } from './components/Timeline/TimelinePanel';
import { Toaster } from './components/ui/Toaster';
import { PreviewViewport } from './components/Viewport/PreviewViewport';
import { TransportBar } from './components/Viewport/TransportBar';
import { useGlobalKeymap } from './keymap/useGlobalKeymap';
import { useStudioStore } from './store/useStudioStore';

/** Four-zone NLE shell (PROJECT_SPEC §6.2): header, inspector, preview + transport, timeline. */
export function App() {
  const activeModal = useStudioStore((state) => state.activeModal);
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
      {activeModal === 'export' ? <ExportModal /> : null}
      <SmallScreenNotice />
    </div>
  );
}
