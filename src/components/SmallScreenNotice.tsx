import { Monitor } from 'lucide-react';
import { useState } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';

/** Mini Studio is a desktop NLE; below 1024px wide, say so instead of showing a cramped layout. */
export function SmallScreenNotice() {
  const small = useMediaQuery('(max-width: 1023px)');
  const [dismissed, setDismissed] = useState(false);
  if (!small || dismissed) return null;
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-app/95 p-6 backdrop-blur-sm" role="dialog" aria-labelledby="small-screen-title">
      <div className="max-w-sm rounded-xl bg-panel p-6 text-center ring-1 ring-line-strong">
        <div className="mx-auto mb-3 grid size-10 place-items-center rounded-full bg-elevated text-ink-muted ring-1 ring-line">
          <Monitor size={18} strokeWidth={1.5} />
        </div>
        <h2 id="small-screen-title" className="text-sm font-semibold text-ink">
          Best on a desktop screen
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-ink-subtle">
          Mini Studio is laid out like a desktop editor and needs a window at least 1024px wide.
          Widen this window, or continue with a cramped layout.
        </p>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="mt-4 h-8 rounded-md bg-ink px-3 text-xs font-semibold text-app hover:bg-white"
        >
          Continue anyway
        </button>
      </div>
    </div>
  );
}
