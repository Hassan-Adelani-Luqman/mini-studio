import { Blend, Film, Palette, Type } from 'lucide-react';
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useStudioStore } from '../../store/useStudioStore';
import type { InspectorTab } from '../../types/studio';
import { ColorPresetsPanel } from './ColorPresetsPanel';
import { ElementsPanel } from './ElementsPanel';
import { MediaPanel } from './MediaPanel';
import { TransitionsPanel } from './TransitionsPanel';

const TABS: readonly { id: InspectorTab; label: string; icon: ReactNode }[] = [
  { id: 'presets', label: 'Color', icon: <Palette size={15} strokeWidth={1.5} /> },
  { id: 'transitions', label: 'Transitions', icon: <Blend size={15} strokeWidth={1.5} /> },
  { id: 'elements', label: 'Elements', icon: <Type size={15} strokeWidth={1.5} /> },
  { id: 'media', label: 'Media', icon: <Film size={15} strokeWidth={1.5} /> },
];

/** Tabbed inspector rail (PROJECT_SPEC §6.2). Selecting items on the timeline switches tabs. */
export function LeftSidebar() {
  const activeTab = useStudioStore((state) => state.inspectorTab);
  const setInspectorTab = useStudioStore((state) => state.setInspectorTab);
  const tabRefs = useRef(new Map<InspectorTab, HTMLButtonElement>());

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const index = TABS.findIndex((tab) => tab.id === activeTab);
    const next = TABS[(index + (event.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    if (!next) return;
    setInspectorTab(next.id);
    tabRefs.current.get(next.id)?.focus();
  };

  return (
    <aside className="flex w-[340px] shrink-0 flex-col border-r border-line bg-panel" aria-label="Inspector">
      <div role="tablist" aria-label="Inspector panels" onKeyDown={onKeyDown} className="grid h-12 shrink-0 grid-cols-4 border-b border-line px-1.5">
        {TABS.map((tab) => {
          const active = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                if (element) tabRefs.current.set(tab.id, element);
                else tabRefs.current.delete(tab.id);
              }}
              type="button"
              role="tab"
              id={`inspector-tab-${tab.id}`}
              aria-selected={active}
              aria-controls="inspector-panel"
              tabIndex={active ? 0 : -1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setInspectorTab(tab.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                active ? 'text-ink' : 'text-ink-subtle hover:text-ink-muted'
              }`}
            >
              {tab.icon}
              {tab.label}
              {active ? <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-ink" /> : null}
            </button>
          );
        })}
      </div>
      <div
        id="inspector-panel"
        role="tabpanel"
        aria-labelledby={`inspector-tab-${activeTab}`}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {activeTab === 'presets' ? <ColorPresetsPanel /> : null}
        {activeTab === 'transitions' ? <TransitionsPanel /> : null}
        {activeTab === 'elements' ? <ElementsPanel /> : null}
        {activeTab === 'media' ? <MediaPanel /> : null}
      </div>
    </aside>
  );
}
