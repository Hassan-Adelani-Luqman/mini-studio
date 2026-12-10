import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Tooltip } from './Tooltip';

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Accessible name and tooltip text. */
  label: string;
  icon: ReactNode;
  shortcut?: string | null;
  /** Toggle buttons: rendered as pressed and announced with aria-pressed. */
  pressed?: boolean;
  size?: 'sm' | 'md';
  tooltipSide?: 'top' | 'bottom';
  tooltipAlign?: 'center' | 'start' | 'end';
}

/**
 * Square icon button with a tooltip showing its active shortcut. A mouse click does not move
 * focus to the button (so Space afterwards plays the timeline instead of re-clicking it);
 * keyboard users can still Tab to it.
 */
export function IconButton({
  label,
  icon,
  shortcut,
  pressed,
  size = 'md',
  tooltipSide = 'top',
  tooltipAlign = 'center',
  className = '',
  disabled,
  ...rest
}: IconButtonProps) {
  return (
    <Tooltip label={label} shortcut={shortcut} side={tooltipSide} align={tooltipAlign}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        className={`grid shrink-0 place-items-center rounded-md transition-colors disabled:pointer-events-none disabled:opacity-35 ${
          size === 'sm' ? 'size-7' : 'size-8'
        } ${
          pressed
            ? 'bg-elevated text-ink ring-1 ring-line-strong'
            : 'text-ink-muted hover:bg-elevated hover:text-ink'
        } ${className}`}
        {...rest}
      >
        {icon}
      </button>
    </Tooltip>
  );
}

export function ToolbarDivider() {
  return <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-line" />;
}
