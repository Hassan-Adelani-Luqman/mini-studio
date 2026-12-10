import { CircleCheck, Info, TriangleExclamationPoint, X } from 'lucide-react';
import { useEffect } from 'react';
import { useToastStore, type Toast } from '../../ui/toastStore';

const TONE_ICON = {
  info: <Info size={14} strokeWidth={1.75} className="text-accent-cyan" />,
  success: <CircleCheck size={14} strokeWidth={1.75} className="text-overlay-selected" />,
  warning: <TriangleExclamationPoint size={14} strokeWidth={1.75} className="text-warning" />,
} as const;

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useToastStore((state) => state.dismiss);
  useEffect(() => {
    const timer = window.setTimeout(() => dismiss(toast.id), toast.durationMs);
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.durationMs, dismiss]);

  return (
    <div
      role="status"
      className="pointer-events-auto flex items-center gap-2.5 rounded-lg bg-elevated/95 py-2 pr-2 pl-3 text-xs text-ink shadow-popover backdrop-blur-md"
    >
      {TONE_ICON[toast.tone]}
      <span className="max-w-[420px]">{toast.message}</span>
      {toast.action ? (
        <button
          type="button"
          onClick={() => {
            toast.action?.run();
            dismiss(toast.id);
          }}
          className="ml-1 rounded-md bg-ink px-2 py-1 text-2xs font-semibold text-app hover:bg-white"
        >
          {toast.action.label}
        </button>
      ) : null}
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => dismiss(toast.id)}
        className="grid size-6 place-items-center rounded-md text-ink-subtle hover:bg-raised hover:text-ink"
      >
        <X size={13} strokeWidth={1.75} />
      </button>
    </div>
  );
}

/** Stack of toasts under the header. Polite live region, so screen readers announce them. */
export function Toaster() {
  const toasts = useToastStore((state) => state.toasts);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed top-[60px] left-1/2 z-[80] flex -translate-x-1/2 flex-col items-center gap-2"
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
