import { useEffect, useRef } from 'react';
import { playback, renderEngine } from '../../engine/runtime';

/**
 * The 16:9 preview. The RenderEngine owns the canvases inside the host element; React only
 * provides the letterboxed frame and mounts / unmounts the engine.
 */
export function PreviewViewport() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    renderEngine.mount(host);
    return () => renderEngine.unmount();
  }, []);

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-6 [container-type:size]">
      <div
        ref={hostRef}
        role="button"
        tabIndex={0}
        aria-label="Preview. Click to play or pause."
        onClick={() => playback.toggle()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') playback.toggle();
        }}
        className="relative aspect-video w-[min(100cqw,calc(100cqh*16/9))] cursor-pointer overflow-hidden rounded-[3px] bg-black ring-1 ring-line"
      />
    </div>
  );
}
