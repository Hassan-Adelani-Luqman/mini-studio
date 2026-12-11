/**
 * Key combos: display formatting (this file) and keyboard-event normalisation (added with the
 * global shortcut handler). Canonical combos look like `Mod+Shift+Z`; `Mod` is ⌘ on Apple
 * platforms and Ctrl elsewhere.
 */

interface NavigatorWithUAData extends Navigator {
  userAgentData?: { platform?: string };
}

let applePlatform: boolean | null = null;

export function isApplePlatform(): boolean {
  if (applePlatform === null) {
    if (typeof navigator === 'undefined') return false;
    const nav = navigator as NavigatorWithUAData;
    const platform = nav.userAgentData?.platform ?? nav.platform;
    applePlatform = /mac|iphone|ipad|ipod/i.test(platform) || /Mac OS X/.test(nav.userAgent);
  }
  return applePlatform;
}

const MODIFIERS = ['Mod', 'Ctrl', 'Alt', 'Shift', 'Meta'] as const;
type Modifier = (typeof MODIFIERS)[number];

const APPLE_MODIFIER_LABELS: Record<Modifier, string> = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' };
const OTHER_MODIFIER_LABELS: Record<Modifier, string> = { Mod: 'Ctrl', Ctrl: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Meta: 'Win' };

const KEY_LABELS: Record<string, string> = {
  Tab: 'Tab',
  Home: 'Home',
  End: 'End',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Escape: 'Esc',
  Enter: '↵',
  Space: 'Space',
  Delete: 'Del',
};

/** Splits a canonical combo into its parts: `Mod+=` → ['Mod', '='], `Shift+?` → ['Shift', '?']. */
export function splitCombo(combo: string): string[] {
  const parts = combo.split('+');
  // A trailing empty part means the key itself was '+' (e.g. `Mod++`).
  if (parts[parts.length - 1] === '' && parts.length > 1) {
    parts.splice(parts.length - 2, 2, '+');
  }
  return parts.filter((part) => part.length > 0);
}

function isModifier(part: string): part is Modifier {
  return (MODIFIERS as readonly string[]).includes(part);
}

/** One label per key cap, platform-aware: `Mod+Shift+Z` → ['⌘', '⇧', 'Z'] or ['Ctrl', 'Shift', 'Z']. */
export function comboToKeycaps(combo: string, apple = isApplePlatform()): string[] {
  return splitCombo(combo).map((part) => {
    if (isModifier(part)) return (apple ? APPLE_MODIFIER_LABELS : OTHER_MODIFIER_LABELS)[part];
    if (part === 'Backspace') return apple ? '⌫' : 'Backspace';
    return KEY_LABELS[part] ?? part;
  });
}

/** Compact single-string label for tooltips and badges: `⌘⇧Z` on Apple, `Ctrl+Shift+Z` elsewhere. */
export function formatComboLabel(combo: string | null, apple = isApplePlatform()): string {
  if (!combo) return 'Unassigned';
  const caps = comboToKeycaps(combo, apple);
  return apple ? caps.join('') : caps.join('+');
}

// ─── Keyboard events → canonical combos ─────────────────────────────────────────────────────────

/** The fields of a KeyboardEvent that normalisation reads (lets tests use plain objects). */
export interface KeyEventLike {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Modifier order in canonical combos. `Ctrl` only appears on Apple (where Mod is ⌘); `Meta` elsewhere. */
const MODIFIER_ORDER = ['Mod', 'Ctrl', 'Alt', 'Shift', 'Meta'] as const;

const MODIFIER_KEYS = new Set([
  'Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'OS', 'Super', 'Hyper', 'Fn', 'FnLock', 'CapsLock', 'NumLock', 'ScrollLock',
]);

/** Synonyms folded into one token. Delete behaves like Backspace (Mac keyboards label Backspace "delete"). */
const KEY_SYNONYMS: Record<string, string> = {
  ' ': 'Space',
  Spacebar: 'Space',
  Esc: 'Escape',
  Del: 'Backspace',
  Delete: 'Backspace',
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  Up: 'ArrowUp',
  Down: 'ArrowDown',
};

const NAMED_KEYS = new Set([
  'Space', 'Backspace', 'Tab', 'Enter', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'Home', 'End', 'PageUp', 'PageDown', 'Insert',
]);

/** Physical keys for symbols when Alt turns them into other characters (⌥= types ≠ on a Mac). */
const CODE_SYMBOLS: Record<string, string> = {
  Equal: '=', Minus: '-', Backslash: '\\', Slash: '/', Comma: ',', Period: '.', Semicolon: ';',
  Quote: "'", BracketLeft: '[', BracketRight: ']', Backquote: '`',
};

function isFunctionKey(key: string): boolean {
  return /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
}

/** The non-modifier part of a key press, or null for keys we don't bind (modifiers, dead keys). */
function keyToken(event: KeyEventLike): string | null {
  if (event.code === 'Space') return 'Space';
  const key = KEY_SYNONYMS[event.key] ?? event.key;
  if (NAMED_KEYS.has(key) || isFunctionKey(key)) return key;

  const letterFromCode = /^Key([A-Z])$/.exec(event.code)?.[1];
  const digitFromCode = /^Digit([0-9])$/.exec(event.code)?.[1];
  if (key.length === 1) {
    const upper = key.toUpperCase();
    // A Latin letter as typed (so shortcuts follow the user's layout, e.g. AZERTY)…
    if (/^[A-Z]$/.test(upper) && !event.altKey) return upper;
    if (/^[0-9]$/.test(key)) return key;
    // …but Alt-modified characters and non-Latin layouts fall back to the physical key.
    if (letterFromCode && (event.altKey || !/^[\x21-\x7e]$/.test(key))) return letterFromCode;
    if (digitFromCode && event.altKey) return digitFromCode;
    if (event.altKey && CODE_SYMBOLS[event.code]) return CODE_SYMBOLS[event.code] ?? key;
    return key;
  }
  if (key === 'Dead' || key === 'Unidentified') {
    return letterFromCode ?? digitFromCode ?? CODE_SYMBOLS[event.code] ?? null;
  }
  return null;
}

/** Symbol keys already encode Shift in the character itself; only letters/digits/named keys keep it. */
function keepsShift(key: string): boolean {
  return key.length > 1 || /^[A-Z0-9]$/.test(key);
}

function joinCombo(modifiers: ReadonlySet<string>, key: string): string {
  const parts: string[] = MODIFIER_ORDER.filter((modifier) => modifiers.has(modifier));
  parts.push(key);
  return parts.join('+');
}

/**
 * Canonical combo for a key press, e.g. `Mod+Shift+Z`, `Shift+?`, `Alt+Backspace`, or null for a
 * lone modifier. `?` is always `Shift+?` so it matches on every layout.
 */
export function normalizeKeyEvent(event: KeyEventLike, apple = isApplePlatform()): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null;
  const key = keyToken(event);
  if (!key) return null;
  const modifiers = new Set<string>();
  if (apple ? event.metaKey : event.ctrlKey) modifiers.add('Mod');
  if (apple && event.ctrlKey) modifiers.add('Ctrl');
  if (!apple && event.metaKey) modifiers.add('Meta');
  if (event.altKey) modifiers.add('Alt');
  if (key === '?' || (event.shiftKey && keepsShift(key))) modifiers.add('Shift');
  return joinCombo(modifiers, key);
}

const MODIFIER_SYNONYMS: Record<string, string> = {
  mod: 'Mod', cmd: 'Mod', command: 'Mod', '⌘': 'Mod', ctrl: 'Mod', control: 'Mod', meta: 'Mod',
  alt: 'Alt', option: 'Alt', opt: 'Alt', '⌥': 'Alt', shift: 'Shift', '⇧': 'Shift',
};

/**
 * Canonical form of a combo string from a file or older data: accepts `Cmd`/`Ctrl` for Mod, any
 * modifier order and letter case. Returns null when there is no key.
 */
export function normalizeCombo(combo: string): string | null {
  const parts = splitCombo(combo.trim());
  const rawKey = parts.pop();
  if (!rawKey) return null;
  const modifiers = new Set<string>();
  for (const part of parts) {
    const modifier = MODIFIER_SYNONYMS[part.toLowerCase()] ?? (isModifier(part) ? part : null);
    if (!modifier) return null;
    modifiers.add(modifier);
  }
  let key = KEY_SYNONYMS[rawKey] ?? rawKey;
  if (key.length === 1) key = key.toUpperCase();
  else if (/^f\d+$/i.test(key)) key = key.toUpperCase();
  if (MODIFIER_SYNONYMS[key.toLowerCase()]) return null;
  if (key === '?') modifiers.add('Shift');
  else if (!keepsShift(key)) modifiers.delete('Shift');
  return joinCombo(modifiers, key);
}

/** True for a press that is only modifiers (the recorder keeps waiting). */
export function isModifierOnly(event: KeyEventLike): boolean {
  return MODIFIER_KEYS.has(event.key);
}
