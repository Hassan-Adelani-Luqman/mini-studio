/**
 * Binding validation for the keymap editor and keymap imports (PROJECT_SPEC FR-6.3): conflicts
 * inside a profile, browser-reserved combos, and applying a new binding with Swap / Override.
 */
import { COMMAND_IDS, KEYMAP_PROFILES, isBuiltInProfileId } from '../data/keymapProfiles';
import type { BuiltInKeymapProfileId, CommandId, KeyBindingMap } from '../types/studio';
import { isRecord } from '../utils/guards';
import { normalizeCombo } from './normalizeKey';

/**
 * Combos the browser keeps for itself (close / new tab or window, quit, reload). Pages can't
 * reliably intercept them, so they can never be bound.
 */
export const BROWSER_RESERVED_COMBOS: readonly string[] = [
  'Mod+W',
  'Mod+T',
  'Mod+N',
  'Mod+Q',
  'Mod+R',
  'Mod+Shift+N',
  'Mod+Shift+T',
  'Mod+Shift+W',
];

const RESERVED = new Set(BROWSER_RESERVED_COMBOS);

export function isBrowserReserved(combo: string): boolean {
  const canonical = normalizeCombo(combo);
  return canonical !== null && RESERVED.has(canonical);
}

/** Which command (other than `except`) currently uses `combo`, if any. */
export function findBindingOwner(
  bindings: Readonly<KeyBindingMap>,
  combo: string,
  except?: CommandId,
): CommandId | null {
  const canonical = normalizeCombo(combo);
  if (!canonical) return null;
  return (
    COMMAND_IDS.find((commandId) => {
      if (commandId === except) return false;
      const bound = bindings[commandId];
      return bound !== null && normalizeCombo(bound) === canonical;
    }) ?? null
  );
}

export type BindingCheck =
  | { kind: 'ok'; combo: string }
  | { kind: 'unchanged' }
  | { kind: 'invalid' }
  | { kind: 'reserved'; combo: string }
  | { kind: 'conflict'; combo: string; owner: CommandId };

/** What would happen if `commandId` were bound to `combo`. */
export function checkBinding(
  bindings: Readonly<KeyBindingMap>,
  commandId: CommandId,
  combo: string,
): BindingCheck {
  const canonical = normalizeCombo(combo);
  if (!canonical) return { kind: 'invalid' };
  if (RESERVED.has(canonical)) return { kind: 'reserved', combo: canonical };
  const current = bindings[commandId];
  if (current !== null && normalizeCombo(current) === canonical) return { kind: 'unchanged' };
  const owner = findBindingOwner(bindings, canonical, commandId);
  return owner ? { kind: 'conflict', combo: canonical, owner } : { kind: 'ok', combo: canonical };
}

export type ConflictResolution = 'swap' | 'override';

/**
 * Binds `commandId` to `combo`. If another command uses the combo: `swap` gives it this command's
 * old combo; `override` leaves it unbound. Never produces duplicate bindings.
 */
export function assignBinding(
  bindings: Readonly<KeyBindingMap>,
  commandId: CommandId,
  combo: string,
  resolution: ConflictResolution = 'override',
): KeyBindingMap {
  const canonical = normalizeCombo(combo);
  const next: KeyBindingMap = { ...bindings };
  if (!canonical) return next;
  const owner = findBindingOwner(bindings, canonical, commandId);
  if (owner) next[owner] = resolution === 'swap' ? bindings[commandId] : null;
  next[commandId] = canonical;
  return next;
}

/** Combos bound to more than one command. */
export function findDuplicateBindings(
  bindings: Readonly<KeyBindingMap>,
): { combo: string; commandIds: CommandId[] }[] {
  const byCombo = new Map<string, CommandId[]>();
  for (const commandId of COMMAND_IDS) {
    const bound = bindings[commandId];
    const canonical = bound === null ? null : normalizeCombo(bound);
    if (!canonical) continue;
    byCombo.set(canonical, [...(byCombo.get(canonical) ?? []), commandId]);
  }
  return [...byCombo]
    .filter(([, commandIds]) => commandIds.length > 1)
    .map(([combo, commandIds]) => ({ combo, commandIds }));
}

// ─── Keymap files ───────────────────────────────────────────────────────────────────────────────

export const KEYMAP_FILE_FORMAT = 'mini-studio/keymap';

export function serializeKeymap(
  bindings: Readonly<KeyBindingMap>,
  baseProfileId: BuiltInKeymapProfileId,
): string {
  return JSON.stringify(
    { format: KEYMAP_FILE_FORMAT, version: 1, baseProfile: baseProfileId, bindings },
    null,
    2,
  );
}

export type KeymapFileResult =
  | { ok: true; bindings: KeyBindingMap; baseProfileId: BuiltInKeymapProfileId }
  | { ok: false; error: string };

/**
 * Validates an imported keymap. Commands missing from the file keep the base profile's binding;
 * combos are normalised; reserved combos and duplicates reject the file with a clear reason.
 */
export function parseKeymapFile(input: unknown): KeymapFileResult {
  if (!isRecord(input) || !isRecord(input.bindings)) {
    return { ok: false, error: "That file isn't a Mini Studio keymap export." };
  }
  const baseProfileId = isBuiltInProfileId(input.baseProfile) ? input.baseProfile : 'studio-default';
  const bindings: KeyBindingMap = { ...KEYMAP_PROFILES[baseProfileId].bindings };
  for (const commandId of COMMAND_IDS) {
    const raw = input.bindings[commandId];
    if (raw === undefined) continue;
    if (raw === null) {
      bindings[commandId] = null;
      continue;
    }
    if (typeof raw !== 'string') return { ok: false, error: `The shortcut for “${commandId}” is not text.` };
    const canonical = normalizeCombo(raw);
    if (!canonical) return { ok: false, error: `“${raw}” isn't a valid shortcut.` };
    if (RESERVED.has(canonical)) return { ok: false, error: `${raw} is reserved by the browser.` };
    bindings[commandId] = canonical;
  }
  const duplicate = findDuplicateBindings(bindings)[0];
  if (duplicate) {
    return { ok: false, error: `${duplicate.combo} is assigned to more than one command.` };
  }
  return { ok: true, bindings, baseProfileId };
}
