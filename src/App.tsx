import { BrandMark } from './components/BrandMark';

/**
 * Four-zone NLE shell (PROJECT_SPEC §6.2). The zones are empty frames for now; later work
 * mounts the header controls, inspector tabs, preview canvases and timeline into them.
 */
export function App() {
  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-app text-ink select-none">
      <header
        className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-panel px-3"
        aria-label="Studio toolbar"
      >
        <BrandMark />
        <span className="text-sm font-semibold tracking-tight">Mini Studio</span>
      </header>

      <main className="flex min-h-0 flex-1">
        <aside
          className="flex w-[340px] shrink-0 flex-col border-r border-line bg-panel"
          aria-label="Inspector"
        >
          <ZoneLabel>Inspector</ZoneLabel>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col bg-viewport" aria-label="Preview">
          {/* Size container so the 16:9 frame can letterbox against both width and height. */}
          <div className="flex min-h-0 flex-1 items-center justify-center p-6 [container-type:size]">
            <div className="flex aspect-video w-[min(100cqw,calc(100cqh*16/9))] items-center justify-center rounded-[3px] border border-line bg-black">
              <ZoneLabel>Preview · 1280×720</ZoneLabel>
            </div>
          </div>
          <div className="h-11 shrink-0 border-t border-line bg-panel" aria-label="Transport" />
        </section>
      </main>

      <section className="h-[250px] shrink-0 border-t border-line bg-panel" aria-label="Timeline">
        <ZoneLabel>Timeline</ZoneLabel>
      </section>
    </div>
  );
}

function ZoneLabel({ children }: { children: string }) {
  return (
    <span className="px-3 py-2 text-2xs font-medium tracking-wide text-ink-faint uppercase">
      {children}
    </span>
  );
}
