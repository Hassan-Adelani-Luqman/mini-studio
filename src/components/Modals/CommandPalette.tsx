import { CornerDownLeft, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ORIGINAL_PRESET_ID } from '../../data/colorPresets';
import { ELEMENT_TEMPLATES } from '../../data/elementTemplates';
import { BUILT_IN_PROFILE_IDS, COMMANDS, getProfileName } from '../../data/keymapProfiles';
import { playback } from '../../engine/runtime';
import { getGradeTargetClip } from '../../hooks/useGradeTarget';
import { executeCommand } from '../../keymap/commands';
import { selectActiveBindings, selectAllPresets, studioStore, useStudioStore } from '../../store/useStudioStore';
import { fuzzyFilter } from '../../ui/fuzzy';
import { switchKeymapProfile } from '../../ui/keymapUi';
import { showToast } from '../../ui/toastStore';
import { Keycaps } from '../ui/Keycaps';
import { Modal } from '../ui/Modal';

interface PaletteItem {
  id: string;
  group: 'Command' | 'Look' | 'Keymap' | 'Element' | 'Project';
  label: string;
  keywords?: string;
  combo?: string | null;
  hint?: string;
  run: () => void;
}

/** Fuzzy launcher for every command, look, keymap and action (PROJECT_SPEC FR-6.5). */
export function CommandPalette() {
  const closeModal = useStudioStore((state) => state.closeModal);
  const bindings = useStudioStore(selectActiveBindings);
  const presets = useStudioStore(selectAllPresets);
  const activeProfileId = useStudioStore((state) => state.keymap.activeProfileId);
  const hasCustomKeymap = useStudioStore((state) => state.keymap.customBindings !== null);
  const hudEnabled = useStudioStore((state) => state.hudEnabled);
  const loopEnabled = useStudioStore((state) => state.loopEnabled);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const items = useMemo<PaletteItem[]>(() => {
    const store = () => studioStore.getState();
    const commands: PaletteItem[] = COMMANDS.filter((command) => command.id !== 'openCommandPalette').map(
      (command) => ({
        id: `command:${command.id}`,
        group: 'Command',
        label: command.label,
        keywords: command.category,
        combo: bindings[command.id],
        run: () => executeCommand(command.id),
      }),
    );
    const looks: PaletteItem[] = presets.map((preset) => ({
      id: `look:${preset.id}`,
      group: 'Look',
      label: preset.id === ORIGINAL_PRESET_ID ? 'Remove look (Original)' : `Apply look: ${preset.name}`,
      keywords: `color grade preset ${preset.category}`,
      run: () => {
        const clip = getGradeTargetClip();
        if (!clip) {
          showToast('Select a clip first, or park the playhead over one.', { tone: 'warning' });
          return;
        }
        store().applyPreset(clip.id, preset.id);
        store().setInspectorTab('presets');
      },
    }));
    const profiles = [...BUILT_IN_PROFILE_IDS, ...(hasCustomKeymap ? (['custom'] as const) : [])];
    const keymaps: PaletteItem[] = profiles
      .filter((profileId) => profileId !== activeProfileId)
      .map((profileId) => ({
        id: `keymap:${profileId}`,
        group: 'Keymap',
        label: `Switch keymap to ${getProfileName(profileId)}`,
        keywords: 'shortcuts profile migrate',
        run: () => switchKeymapProfile(profileId),
      }));
    const elements: PaletteItem[] = ELEMENT_TEMPLATES.map((template) => ({
      id: `element:${template.type}`,
      group: 'Element',
      label: `Add ${template.label} at playhead`,
      keywords: 'overlay text title',
      run: () => {
        store().addOverlay(template.type, playback.getTime());
      },
    }));
    const project: PaletteItem[] = [
      {
        id: 'project:hud',
        group: 'Project',
        label: hudEnabled ? 'Hide keystroke HUD' : 'Show keystroke HUD',
        keywords: 'overlay keys display',
        run: () => store().setHudEnabled(!hudEnabled),
      },
      {
        id: 'project:loop',
        group: 'Project',
        label: loopEnabled ? 'Turn looping off' : 'Turn looping on',
        keywords: 'repeat playback',
        run: () => store().toggleLoop(),
      },
      {
        id: 'project:import',
        group: 'Project',
        label: 'Import video…',
        keywords: 'media upload file mp4 webm',
        run: () => store().setInspectorTab('media'),
      },
      {
        id: 'project:export',
        group: 'Project',
        label: 'Export…',
        keywords: 'render png webm snapshot download',
        run: () => store().openModal('export'),
      },
      {
        id: 'project:reset',
        group: 'Project',
        label: 'Reset demo project…',
        keywords: 'restore start over',
        run: () => store().openModal('resetDemo'),
      },
    ];
    return [...commands, ...looks, ...keymaps, ...elements, ...project];
  }, [bindings, presets, activeProfileId, hasCustomKeymap, hudEnabled, loopEnabled]);

  const results = fuzzyFilter(items, query, (item) => `${item.label} ${item.group} ${item.keywords ?? ''}`);
  const active = results[Math.min(activeIndex, results.length - 1)];

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, query]);

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    closeModal();
    item.run();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => (Math.min(index, results.length - 1) + step + results.length) % Math.max(1, results.length));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      run(active);
    }
  };

  return (
    <Modal labelledBy="command-palette-label" onClose={closeModal} placement="top" className="w-full max-w-[560px]">
      <h2 id="command-palette-label" className="sr-only">
        Command palette
      </h2>
      <div className="flex items-center gap-2.5 border-b border-line px-4">
        <Search size={15} strokeWidth={1.75} className="shrink-0 text-ink-subtle" />
        <input
          data-autofocus
          value={query}
          role="combobox"
          aria-expanded="true"
          aria-controls="command-palette-list"
          aria-activedescendant={active ? `palette-${active.id}` : undefined}
          aria-label="Search commands, looks and actions"
          placeholder="Search commands, looks and actions…"
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onKeyDown}
          className="h-12 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint"
        />
        <Keycaps combo={bindings.openCommandPalette} size="xs" tone="muted" />
      </div>
      <ul id="command-palette-list" ref={listRef} role="listbox" aria-label="Results" className="max-h-[360px] overflow-y-auto p-1.5">
        {results.length === 0 ? (
          <li className="px-3 py-6 text-center text-xs text-ink-subtle">No matches for “{query}”.</li>
        ) : (
          results.map((item, index) => {
            const selected = item === active;
            return (
              <li
                key={item.id}
                id={`palette-${item.id}`}
                role="option"
                aria-selected={selected}
                onMouseMove={() => setActiveIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => run(item)}
                className={`flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-xs ${
                  selected ? 'bg-elevated text-ink' : 'text-ink-muted'
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <span className="shrink-0 text-[10px] tracking-wide text-ink-faint uppercase">{item.group}</span>
                {item.combo !== undefined ? <Keycaps combo={item.combo} size="xs" tone={selected ? 'default' : 'muted'} /> : null}
              </li>
            );
          })
        )}
      </ul>
      <div className="flex items-center gap-3 border-t border-line px-4 py-2 text-[10px] text-ink-faint">
        <span className="flex items-center gap-1">
          <kbd className="rounded border border-line px-1 font-mono">↑↓</kbd> navigate
        </span>
        <span className="flex items-center gap-1">
          <CornerDownLeft size={11} /> run
        </span>
        <span className="flex items-center gap-1">
          <kbd className="rounded border border-line px-1 font-mono">Esc</kbd> close
        </span>
        <span className="ml-auto">Shortcuts shown for {getProfileName(activeProfileId)}</span>
      </div>
    </Modal>
  );
}
