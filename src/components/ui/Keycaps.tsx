import { comboToKeycaps } from '../../keymap/normalizeKey';

interface KeycapsProps {
  combo: string | null;
  size?: 'xs' | 'sm' | 'md';
  tone?: 'default' | 'accent' | 'muted' | 'strike';
  className?: string;
}

const SIZE = {
  xs: 'h-4 min-w-4 px-1 text-[10px]',
  sm: 'h-5 min-w-5 px-1.5 text-[11px]',
  md: 'h-7 min-w-7 px-2 text-xs',
} as const;

const TONE = {
  default: 'border-line-strong bg-elevated text-ink',
  accent: 'border-accent-indigo/60 bg-accent-indigo/15 text-ink',
  muted: 'border-line bg-transparent text-ink-subtle',
  strike: 'border-line bg-transparent text-ink-subtle line-through decoration-danger decoration-2',
} as const;

/** A combo as individual key caps (⌘ ⇧ Z on Apple, Ctrl Shift Z elsewhere). */
export function Keycaps({ combo, size = 'sm', tone = 'default', className = '' }: KeycapsProps) {
  if (!combo) {
    return <span className={`text-2xs text-ink-faint italic ${className}`}>Unassigned</span>;
  }
  return (
    <span className={`inline-flex items-center gap-0.5 ${className}`} aria-label={comboToKeycaps(combo).join(' ')}>
      {comboToKeycaps(combo).map((cap, index) => (
        <kbd
          key={`${cap}-${index}`}
          aria-hidden="true"
          className={`inline-flex items-center justify-center rounded-[4px] border border-b-2 font-mono leading-none ${SIZE[size]} ${TONE[tone]}`}
        >
          {cap}
        </kbd>
      ))}
    </span>
  );
}
