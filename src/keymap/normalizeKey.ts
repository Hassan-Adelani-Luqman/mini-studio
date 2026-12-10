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

const MODIFIERS = ['Mod', 'Alt', 'Shift'] as const;
type Modifier = (typeof MODIFIERS)[number];

const APPLE_MODIFIER_LABELS: Record<Modifier, string> = { Mod: '⌘', Alt: '⌥', Shift: '⇧' };
const OTHER_MODIFIER_LABELS: Record<Modifier, string> = { Mod: 'Ctrl', Alt: 'Alt', Shift: 'Shift' };

const KEY_LABELS: Record<string, string> = {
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
