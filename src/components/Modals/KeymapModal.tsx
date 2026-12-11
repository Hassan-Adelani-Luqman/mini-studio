import { ArrowRight, Check, Download, FolderInput, Keyboard, RotateCcw, TriangleExclamationPoint, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  BUILT_IN_PROFILE_IDS,
  COMMANDS,
  KEYMAP_PROFILES,
  diffKeymaps,
  getCommandLabel,
  getProfileName,
} from '../../data/keymapProfiles';
import {
  BROWSER_RESERVED_COMBOS,
  assignBinding,
  checkBinding,
  parseKeymapFile,
  serializeKeymap,
  type ConflictResolution,
} from '../../keymap/conflictDetector';
import { comboToKeycaps, formatComboLabel, isApplePlatform, isModifierOnly, normalizeKeyEvent } from '../../keymap/normalizeKey';
import { setRecordingKeybind } from '../../keymap/recorderState';
import { selectActiveBindings, studioStore, useStudioStore } from '../../store/useStudioStore';
import type { CommandId, KeyBindingMap, KeymapProfileId } from '../../types/studio';
import { downloadText } from '../../ui/download';
import { switchKeymapProfile, useKeymapUi } from '../../ui/keymapUi';
import { showToast } from '../../ui/toastStore';
import { Keycaps } from '../ui/Keycaps';
import { Modal } from '../ui/Modal';
import { PanelButton } from '../ui/PanelParts';

/** Renders `{Mod+K}`-style tokens in profile descriptions with the platform's key labels. */
function formatDescription(text: string): string {
  return text.replace(/\{([^}]+)\}/g, (_match, combo: string) => formatComboLabel(combo));
}

type Pending =
  | { kind: 'reserved'; combo: string }
  | { kind: 'conflict'; commandId: CommandId; combo: string; owner: CommandId }
  | { kind: 'replace'; next: KeyBindingMap; changed: CommandId | null };

function heldModifiers(event: KeyboardEvent): string[] {
  const apple = isApplePlatform();
  const caps: string[] = [];
  if (apple ? event.metaKey : event.ctrlKey) caps.push(apple ? '⌘' : 'Ctrl');
  if (apple && event.ctrlKey) caps.push('⌃');
  if (event.altKey) caps.push(apple ? '⌥' : 'Alt');
  if (event.shiftKey) caps.push(apple ? '⇧' : 'Shift');
  return caps;
}

/**
 * Keymap settings & migration (PROJECT_SPEC FR-6.3): one-click profiles with a live diff,
 * a keybind recorder with conflict resolution, browser-reserved guard, import / export, reset.
 */
export function KeymapModal() {
  const closeModal = useStudioStore((state) => state.closeModal);
  const keymap = useStudioStore((state) => state.keymap);
  const bindings = useStudioStore(selectActiveBindings);
  const setCustomBindings = useStudioStore((state) => state.setCustomBindings);
  const resetKeymapToDefaults = useStudioStore((state) => state.resetKeymapToDefaults);
  // The comparison the modal opened with ("View Diff"), then whatever a card click switched from.
  const [diffFrom, setDiffFrom] = useState(() => useKeymapUi.getState().diffFrom);
  useEffect(() => {
    useKeymapUi.setState({ diffFrom: null });
  }, []);

  const [preview, setPreview] = useState<KeymapProfileId | null>(null);
  const [changesOnly, setChangesOnly] = useState(false);
  const [recording, setRecording] = useState<CommandId | null>(null);
  const [held, setHeld] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [flash, setFlash] = useState<CommandId | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const activeId = keymap.activeProfileId;
  const baseProfileId = activeId === 'custom' ? keymap.customBaseProfileId : activeId;
  const profiles: KeymapProfileId[] = [...BUILT_IN_PROFILE_IDS, ...(keymap.customBindings ? (['custom'] as const) : [])];
  const bindingsOf = (profileId: KeymapProfileId): Readonly<KeyBindingMap> =>
    profileId === 'custom' ? (keymap.customBindings ?? bindings) : KEYMAP_PROFILES[profileId].bindings;

  /** Saves edited bindings as the Custom keymap, asking first if that would replace another one. */
  const commit = (next: KeyBindingMap, changed: CommandId | null, confirmed = false) => {
    const current = studioStore.getState().keymap;
    if (!confirmed && current.activeProfileId !== 'custom' && current.customBindings !== null) {
      setPending({ kind: 'replace', next, changed });
      return;
    }
    setCustomBindings(next);
    setPending(null);
    setFlash(changed);
  };

  // Recorder: capture the next key combo before anything else sees it.
  useEffect(() => {
    if (!recording) return;
    setRecordingKeybind(true);
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setRecording(null);
        setHeld([]);
        setPending(null);
        return;
      }
      if (isModifierOnly(event)) {
        setHeld(heldModifiers(event));
        return;
      }
      const combo = normalizeKeyEvent(event);
      if (!combo) return;
      const current = selectActiveBindings(studioStore.getState());
      const check = checkBinding(current, recording, combo);
      setHeld([]);
      switch (check.kind) {
        case 'invalid':
          return;
        case 'reserved':
          setPending({ kind: 'reserved', combo: check.combo });
          return;
        case 'unchanged':
          setRecording(null);
          setPending(null);
          return;
        case 'conflict':
          setRecording(null);
          setPending({ kind: 'conflict', commandId: recording, combo: check.combo, owner: check.owner });
          return;
        case 'ok':
          setRecording(null);
          commit(assignBinding(current, recording, check.combo), recording);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => setHeld(heldModifiers(event));
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      setRecordingKeybind(false);
    };
    // `commit` only reads the store at call time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording]);

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), 1600);
    return () => window.clearTimeout(timer);
  }, [flash]);

  const resolveConflict = (resolution: ConflictResolution) => {
    if (pending?.kind !== 'conflict') return;
    const current = selectActiveBindings(studioStore.getState());
    commit(assignBinding(current, pending.commandId, pending.combo, resolution), pending.commandId);
  };

  const importFile = async (file: File) => {
    try {
      const result = parseKeymapFile(JSON.parse(await file.text()) as unknown);
      if (!result.ok) {
        showToast(result.error, { tone: 'warning' });
        return;
      }
      setCustomBindings(result.bindings, result.baseProfileId);
      showToast(`Imported a Custom keymap based on ${getProfileName(result.baseProfileId)}.`, { tone: 'success' });
    } catch {
      showToast("That file isn't valid JSON.", { tone: 'warning' });
    }
  };

  // What the table compares: a hovered profile card, else the last switch ("View Diff").
  const previewTarget = preview && preview !== activeId ? preview : null;
  const comparison = previewTarget
    ? { from: bindings, to: bindingsOf(previewTarget), title: `Switching to ${getProfileName(previewTarget)}` }
    : diffFrom && diffKeymaps(diffFrom.bindings, bindings).length > 0
      ? { from: diffFrom.bindings, to: bindings, title: `Changed from ${diffFrom.name}` }
      : null;
  const changes = comparison ? diffKeymaps(comparison.from, comparison.to) : [];
  const changed = new Set(changes.map((entry) => entry.commandId));
  const rows = changesOnly && comparison ? COMMANDS.filter((command) => changed.has(command.id)) : COMMANDS;

  return (
    <Modal
      labelledBy="keymap-title"
      onClose={() => (pending && pending.kind !== 'reserved' ? setPending(null) : closeModal())}
      className="h-[min(740px,90vh)] w-full max-w-[880px]"
    >
      <div className="flex items-start gap-3 border-b border-line px-6 py-4">
        <div className="grid size-9 place-items-center rounded-lg bg-elevated text-ink ring-1 ring-line">
          <Keyboard size={17} strokeWidth={1.5} />
        </div>
        <div>
          <h2 id="keymap-title" className="text-sm font-semibold text-ink">
            Keyboard Shortcuts
          </h2>
          <p className="text-xs text-ink-subtle">
            Bring your muscle memory: switch keymaps in one click, then customize any shortcut.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close keyboard shortcuts"
          onClick={closeModal}
          className="ml-auto grid size-8 place-items-center rounded-md text-ink-subtle hover:bg-elevated hover:text-ink"
        >
          <X size={16} />
        </button>
      </div>

      <div className={`grid gap-2 border-b border-line px-6 py-4 ${profiles.length === 4 ? 'grid-cols-4' : 'grid-cols-3'}`} role="radiogroup" aria-label="Keymap profile">
        {profiles.map((profileId) => {
          const isActive = profileId === activeId;
          const delta = diffKeymaps(bindings, bindingsOf(profileId)).length;
          const edits = diffKeymaps(KEYMAP_PROFILES[keymap.customBaseProfileId].bindings, bindingsOf('custom')).length;
          const description =
            profileId === 'custom'
              ? `Based on ${getProfileName(keymap.customBaseProfileId)} · ${edits} edit${edits === 1 ? '' : 's'}`
              : formatDescription(KEYMAP_PROFILES[profileId].description);
          return (
            <button
              key={profileId}
              type="button"
              role="radio"
              aria-checked={isActive}
              data-autofocus={isActive ? true : undefined}
              onMouseEnter={() => setPreview(profileId)}
              onMouseLeave={() => setPreview(null)}
              onFocus={() => setPreview(profileId)}
              onBlur={() => setPreview(null)}
              onClick={() => {
                setPending(null);
                const previous = switchKeymapProfile(profileId, { toast: false });
                if (previous) setDiffFrom(previous);
              }}
              className={`flex flex-col rounded-lg p-3 text-left transition-colors ${
                isActive ? 'bg-elevated ring-2 ring-ink' : 'bg-app/40 ring-1 ring-line hover:bg-elevated hover:ring-line-strong'
              }`}
            >
              <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                {getProfileName(profileId)}
                {isActive ? <Check size={12} strokeWidth={2.5} className="ml-auto" /> : null}
              </span>
              <span className="mt-1 line-clamp-2 text-[11px] leading-snug text-ink-subtle">{description}</span>
              <span className={`mt-2 text-[10px] font-medium ${isActive ? 'text-ink-muted' : 'text-accent-indigo'}`}>
                {isActive ? 'Active' : delta === 0 ? 'Identical' : `${delta} shortcut${delta === 1 ? '' : 's'} differ`}
              </span>
            </button>
          );
        })}
      </div>

      {pending ? <PendingBanner pending={pending} onResolve={resolveConflict} onConfirmReplace={() => pending.kind === 'replace' && commit(pending.next, pending.changed, true)} onCancel={() => setPending(null)} baseName={getProfileName(keymap.customBaseProfileId)} /> : null}

      <div className="flex items-center gap-3 px-6 pt-3 pb-2">
        <span className="text-2xs font-semibold tracking-wider text-ink-subtle uppercase">
          {comparison ? `${comparison.title} · ${changes.length} change${changes.length === 1 ? '' : 's'}` : `${getProfileName(activeId)} shortcuts`}
        </span>
        {comparison ? (
          <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-2xs text-ink-subtle">
            <input type="checkbox" checked={changesOnly} onChange={(event) => setChangesOnly(event.target.checked)} className="accent-accent-indigo" />
            Changes only
          </label>
        ) : (
          <span className="ml-auto text-2xs text-ink-faint">Click a shortcut to change it</span>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-3">
        <table className="w-full border-separate border-spacing-y-0.5 text-xs">
          <thead className="sr-only">
            <tr>
              <th>Action</th>
              <th>Category</th>
              <th>Shortcut</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((command) => {
              const isChanged = changed.has(command.id);
              const isRecording = recording === command.id;
              const from = comparison?.from[command.id] ?? null;
              const to = comparison?.to[command.id] ?? bindings[command.id];
              return (
                <tr key={command.id} className={isChanged ? 'bg-accent-indigo/[0.07]' : flash === command.id ? 'bg-overlay-selected/10' : ''}>
                  <td className="rounded-l-md py-1.5 pl-3 text-ink">{command.label}</td>
                  <td className="py-1.5 text-2xs text-ink-faint">{command.category}</td>
                  <td className="rounded-r-md py-1 pr-2 text-right">
                    {previewTarget ? (
                      isChanged ? (
                        <span className="inline-flex items-center gap-2">
                          <Keycaps combo={from} size="xs" tone="strike" />
                          <ArrowRight size={11} className="text-ink-faint" />
                          <Keycaps combo={to} size="xs" tone="accent" />
                        </span>
                      ) : (
                        <Keycaps combo={bindings[command.id]} size="xs" tone="muted" />
                      )
                    ) : (
                      <button
                        type="button"
                        aria-label={`${command.label}: ${formatComboLabel(bindings[command.id])}. Press to record a new shortcut.`}
                        onClick={() => {
                          setPending(null);
                          setHeld([]);
                          setRecording(isRecording ? null : command.id);
                        }}
                        className={`inline-flex min-h-7 min-w-[120px] items-center justify-end rounded-md px-2 py-1 ring-1 transition-colors ${
                          isRecording
                            ? 'animate-pulse bg-accent-indigo/15 ring-accent-indigo'
                            : 'ring-transparent hover:bg-elevated hover:ring-line'
                        }`}
                      >
                        {isRecording ? (
                          <span className="text-2xs text-ink">
                            {held.length > 0 ? `${held.join(isApplePlatform() ? '' : '+')} + …` : 'Press keys… (Esc to cancel)'}
                          </span>
                        ) : comparison && isChanged ? (
                          <span className="inline-flex items-center gap-2">
                            <Keycaps combo={from} size="xs" tone="strike" />
                            <ArrowRight size={11} className="text-ink-faint" />
                            <Keycaps combo={to} size="xs" tone="accent" />
                          </span>
                        ) : (
                          <Keycaps combo={bindings[command.id]} size="xs" />
                        )}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex items-center gap-2 border-t border-line bg-app/40 px-6 py-3">
        <PanelButton size="sm" icon={<FolderInput size={13} />} onClick={() => fileRef.current?.click()}>
          Import JSON
        </PanelButton>
        <PanelButton
          size="sm"
          icon={<Download size={13} />}
          onClick={() => downloadText(`mini-studio-keymap-${activeId}.json`, serializeKeymap(bindings, baseProfileId))}
        >
          Export JSON
        </PanelButton>
        <PanelButton size="sm" tone="ghost" icon={<RotateCcw size={13} />} disabled={activeId !== 'custom'} onClick={resetKeymapToDefaults}>
          Reset to {getProfileName(baseProfileId)}
        </PanelButton>
        <span className="ml-auto text-[10px] text-ink-faint">
          Reserved by the browser: {BROWSER_RESERVED_COMBOS.slice(0, 5).map((combo) => formatComboLabel(combo)).join(' ')}
        </span>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          aria-label="Import keymap file"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void importFile(file);
          }}
        />
      </div>
    </Modal>
  );
}

function PendingBanner({
  pending,
  onResolve,
  onConfirmReplace,
  onCancel,
  baseName,
}: {
  pending: Pending;
  onResolve: (resolution: ConflictResolution) => void;
  onConfirmReplace: () => void;
  onCancel: () => void;
  baseName: string;
}) {
  const shell = 'mx-6 mt-3 flex items-center gap-3 rounded-lg px-3 py-2.5 text-xs';
  if (pending.kind === 'reserved') {
    return (
      <div role="alert" className={`${shell} bg-warning/10 text-ink ring-1 ring-warning/30`}>
        <TriangleExclamationPoint size={14} className="shrink-0 text-warning" />
        <span>
          <strong>{comboToKeycaps(pending.combo).join(isApplePlatform() ? '' : '+')}</strong> is reserved by the browser and
          can't be used. Try another shortcut, or press Esc.
        </span>
      </div>
    );
  }
  if (pending.kind === 'replace') {
    return (
      <div role="alert" className={`${shell} bg-elevated text-ink ring-1 ring-line-strong`}>
        <TriangleExclamationPoint size={14} className="shrink-0 text-warning" />
        <span className="min-w-0 flex-1">
          Editing this profile replaces your Custom keymap (based on {baseName}).
        </span>
        <PanelButton size="sm" tone="primary" onClick={onConfirmReplace}>
          Replace Custom
        </PanelButton>
        <PanelButton size="sm" tone="ghost" onClick={onCancel}>
          Cancel
        </PanelButton>
      </div>
    );
  }
  return (
    <div role="alert" className={`${shell} bg-accent-indigo/10 text-ink ring-1 ring-accent-indigo/40`}>
      <TriangleExclamationPoint size={14} className="shrink-0 text-accent-indigo" />
      <span className="min-w-0 flex-1">
        <Keycaps combo={pending.combo} size="xs" /> is already used by <strong>{getCommandLabel(pending.owner)}</strong>.
      </span>
      <PanelButton size="sm" tone="primary" onClick={() => onResolve('swap')} title="Give it this command's current shortcut">
        Swap Bindings
      </PanelButton>
      <PanelButton size="sm" onClick={() => onResolve('override')} title="Leave it without a shortcut">
        Override
      </PanelButton>
      <PanelButton size="sm" tone="ghost" onClick={onCancel}>
        Cancel
      </PanelButton>
    </div>
  );
}
