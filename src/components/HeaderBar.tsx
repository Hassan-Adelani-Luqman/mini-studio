import { Check, ChevronDown, Download, Keyboard, Redo2, RotateCcw, Search, Sparkles, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { BUILT_IN_PROFILE_IDS, getProfileName } from '../data/keymapProfiles';
import { useShortcutLabel } from '../hooks/useShortcutLabel';
import { selectActiveBindings, selectCanRedo, selectCanUndo, useStudioStore } from '../store/useStudioStore';
import type { KeymapProfileId } from '../types/studio';
import { openKeymapModal, switchKeymapProfile } from '../ui/keymapUi';
import { BrandMark } from './BrandMark';
import { IconButton } from './ui/IconButton';
import { Keycaps } from './ui/Keycaps';
import { Tooltip } from './ui/Tooltip';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

/** Top bar (PROJECT_SPEC §6.2): brand + history, keymap switcher, and app actions. */
export function HeaderBar() {
  const canUndo = useStudioStore(selectCanUndo);
  const canRedo = useStudioStore(selectCanRedo);
  const undo = useStudioStore((state) => state.undo);
  const redo = useStudioStore((state) => state.redo);
  const hudEnabled = useStudioStore((state) => state.hudEnabled);
  const setHudEnabled = useStudioStore((state) => state.setHudEnabled);
  const openModal = useStudioStore((state) => state.openModal);
  const paletteCombo = useStudioStore((state) => selectActiveBindings(state).openCommandPalette);
  const undoShortcut = useShortcutLabel('undo');
  const redoShortcut = useShortcutLabel('redo');
  const paletteShortcut = useShortcutLabel('openCommandPalette');

  return (
    <header className="relative z-40 flex h-12 shrink-0 items-center gap-2 border-b border-line bg-panel px-3" aria-label="Studio toolbar">
      <div className="flex items-center gap-2.5">
        <BrandMark />
        <span className="text-sm font-semibold tracking-tight">Mini Studio</span>
        <span aria-hidden="true" className="mx-1 h-4 w-px bg-line" />
        <IconButton label="Undo" shortcut={undoShortcut} disabled={!canUndo} icon={<Undo2 {...ICON} />} tooltipSide="bottom" onClick={() => undo()} />
        <IconButton label="Redo" shortcut={redoShortcut} disabled={!canRedo} icon={<Redo2 {...ICON} />} tooltipSide="bottom" onClick={() => redo()} />
      </div>

      <div className="absolute left-1/2 -translate-x-1/2">
        <KeymapPill />
        <WelcomeHint />
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        <Tooltip label="Show the keys you press over the preview" side="bottom">
          <button
            type="button"
            aria-pressed={hudEnabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setHudEnabled(!hudEnabled)}
            className={`h-7 rounded-full px-2.5 font-mono text-[10px] font-semibold tracking-wide ring-1 transition-colors ${
              hudEnabled ? 'bg-elevated text-ink ring-line-strong' : 'text-ink-subtle ring-line hover:text-ink'
            }`}
          >
            HUD: {hudEnabled ? 'ON' : 'OFF'}
          </button>
        </Tooltip>
        <Tooltip label="Command palette" shortcut={paletteShortcut} side="bottom">
          <button
            type="button"
            aria-label="Open command palette"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => openModal('commandPalette')}
            className="flex h-7 items-center gap-2 rounded-md bg-app/60 pr-1 pl-2 text-2xs text-ink-subtle ring-1 ring-line transition-colors hover:text-ink hover:ring-line-strong"
          >
            <Search size={13} strokeWidth={1.75} />
            <span className="hidden xl:inline">Search commands</span>
            <Keycaps combo={paletteCombo} size="xs" tone="muted" />
          </button>
        </Tooltip>
        <IconButton label="Reset demo project" icon={<RotateCcw {...ICON} />} tooltipSide="bottom" tooltipAlign="end" onClick={() => openModal('resetDemo')} />
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => openModal('export')}
          className="ml-1 flex h-8 items-center gap-1.5 rounded-md bg-ink px-3 text-xs font-semibold text-app transition-colors hover:bg-white"
        >
          <Download size={14} strokeWidth={2} />
          Export
        </button>
      </div>
    </header>
  );
}

/** First-visit nudge toward the headline feature. Dismissed for good once closed or acted on. */
function WelcomeHint() {
  const dismissed = useStudioStore((state) => state.welcomeDismissed);
  const dismissWelcome = useStudioStore((state) => state.dismissWelcome);
  if (dismissed) return null;
  return (
    <div
      role="note"
      className="welcome-float absolute top-full left-1/2 mt-3 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[#1b1d3a]/95 py-1.5 pr-1.5 pl-3 text-2xs whitespace-nowrap text-ink shadow-elevated ring-1 ring-accent-indigo/45 backdrop-blur-md"
    >
      <Sparkles size={12} className="shrink-0 text-accent-indigo" />
      <span>
        Try switching to the <strong className="font-semibold">Premiere Pro</strong> or{' '}
        <strong className="font-semibold">Final Cut Pro</strong> keymap ↑
      </span>
      <button
        type="button"
        aria-label="Dismiss keymap hint"
        onMouseDown={(event) => event.preventDefault()}
        onClick={dismissWelcome}
        className="grid size-5 place-items-center rounded-full text-ink-subtle hover:bg-white/10 hover:text-ink"
      >
        <X size={11} strokeWidth={2} />
      </button>
    </div>
  );
}

function KeymapPill() {
  const activeProfileId = useStudioStore((state) => state.keymap.activeProfileId);
  const hasCustom = useStudioStore((state) => state.keymap.customBindings !== null);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const profiles: KeymapProfileId[] = [...BUILT_IN_PROFILE_IDS, ...(hasCustom ? (['custom'] as const) : [])];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    const activeIndex = Math.max(0, profiles.indexOf(activeProfileId));
    itemRefs.current[activeIndex]?.focus();
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
    // Focus the active item only when the menu opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const choose = (profileId: KeymapProfileId) => {
    setOpen(false);
    switchKeymapProfile(profileId);
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current.filter((item): item is HTMLButtonElement => item !== null);
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      const next = items[(index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length];
      next?.focus();
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Keymap: ${getProfileName(activeProfileId)}. Change keymap`}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((value) => !value)}
        className={`flex h-8 items-center gap-2 rounded-full px-3 text-xs ring-1 transition-colors ${
          open ? 'bg-elevated text-ink ring-line-strong' : 'bg-app/60 text-ink-muted ring-line hover:text-ink hover:ring-line-strong'
        }`}
      >
        <Keyboard size={14} strokeWidth={1.5} />
        <span>
          Keymap: <span className="font-semibold text-ink">{getProfileName(activeProfileId)}</span>
        </span>
        <ChevronDown size={13} strokeWidth={1.75} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Keymap profiles"
          onKeyDown={onMenuKeyDown}
          className="absolute top-full left-1/2 z-[80] mt-2 w-60 -translate-x-1/2 rounded-lg bg-elevated p-1 shadow-popover ring-1 ring-line-strong"
        >
          {profiles.map((profileId, index) => (
            <button
              key={profileId}
              ref={(element) => {
                itemRefs.current[index] = element;
              }}
              type="button"
              role="menuitemradio"
              aria-checked={profileId === activeProfileId}
              onClick={() => choose(profileId)}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-ink-muted outline-none hover:bg-raised hover:text-ink focus-visible:bg-raised focus-visible:text-ink"
            >
              <span className="grid size-4 place-items-center">
                {profileId === activeProfileId ? <Check size={13} strokeWidth={2.25} className="text-ink" /> : null}
              </span>
              {getProfileName(profileId)}
            </button>
          ))}
          <div className="my-1 h-px bg-line" />
          <button
            ref={(element) => {
              itemRefs.current[profiles.length] = element;
            }}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              openKeymapModal();
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-ink-muted outline-none hover:bg-raised hover:text-ink focus-visible:bg-raised focus-visible:text-ink"
          >
            <span className="grid size-4 place-items-center">
              <Keyboard size={13} strokeWidth={1.5} />
            </span>
            Compare / Customize…
          </button>
        </div>
      ) : null}
    </div>
  );
}
