import type { ReactNode } from 'react';

interface TooltipProps {
  label: string;
  /** Shortcut label shown as a key cap, e.g. `⌘K`. */
  shortcut?: string | null;
  side?: 'top' | 'bottom';
  align?: 'center' | 'start' | 'end';
  children: ReactNode;
}

const ALIGN_CLASS = {
  center: 'left-1/2 -translate-x-1/2',
  start: 'left-0',
  end: 'right-0',
} as const;

/** Hover / keyboard-focus tooltip in pure CSS. Appears after a short delay, like native tools. */
export function Tooltip({ label, shortcut, side = 'top', align = 'center', children }: TooltipProps) {
  return (
    <span className="group/tooltip relative inline-flex">
      {children}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute z-[70] flex items-center gap-2 whitespace-nowrap rounded-md bg-raised px-2 py-1 text-2xs font-medium text-ink opacity-0 shadow-popover transition-opacity duration-100 group-hover/tooltip:opacity-100 group-hover/tooltip:delay-[450ms] group-has-[:focus-visible]/tooltip:opacity-100 ${ALIGN_CLASS[align]} ${
          side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
        }`}
      >
        {label}
        {shortcut ? <Kbd>{shortcut}</Kbd> : null}
      </span>
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-line-strong bg-elevated px-1 py-px font-mono text-[10px] leading-none text-ink-muted">
      {children}
    </kbd>
  );
}
