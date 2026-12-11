import type { ButtonHTMLAttributes, ReactNode } from 'react';

/** A titled block inside an inspector panel. */
export function PanelSection({
  title,
  action,
  children,
  className = '',
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`border-b border-line px-4 py-4 last:border-b-0 ${className}`}>
      {title || action ? (
        <div className="mb-3 flex items-center gap-2">
          {title ? (
            <h3 className="text-2xs font-semibold tracking-wider text-ink-subtle uppercase">{title}</h3>
          ) : null}
          {action ? <div className="ml-auto flex items-center gap-1">{action}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

type ButtonTone = 'primary' | 'secondary' | 'ghost' | 'danger';

const TONE_CLASS: Record<ButtonTone, string> = {
  primary: 'bg-ink text-app hover:bg-white',
  secondary: 'bg-elevated text-ink ring-1 ring-line hover:bg-raised hover:ring-line-strong',
  ghost: 'text-ink-muted hover:bg-elevated hover:text-ink',
  danger: 'text-danger hover:bg-danger/10',
};

interface PanelButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: ButtonTone;
  icon?: ReactNode;
  size?: 'sm' | 'md';
}

/** Text button for panels. Like IconButton, a mouse click doesn't take keyboard focus. */
export function PanelButton({
  tone = 'secondary',
  icon,
  size = 'md',
  className = '',
  children,
  type = 'button',
  ...rest
}: PanelButtonProps) {
  return (
    <button
      type={type}
      onMouseDown={(event) => event.preventDefault()}
      className={`inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:pointer-events-none disabled:opacity-40 ${
        size === 'sm' ? 'h-7 px-2 text-2xs' : 'h-8 px-3 text-xs'
      } ${TONE_CLASS[tone]} ${className}`}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}

/** Friendly placeholder for a panel with nothing to edit yet. */
export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-8 py-10 text-center">
      <div className="mb-3 grid size-10 place-items-center rounded-full bg-elevated text-ink-subtle ring-1 ring-line">
        {icon}
      </div>
      <p className="text-sm font-medium text-ink">{title}</p>
      {children ? <div className="mt-1 text-xs leading-relaxed text-ink-subtle">{children}</div> : null}
    </div>
  );
}
