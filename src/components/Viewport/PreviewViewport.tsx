import { ChevronsLeftRight, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { playback, renderEngine } from '../../engine/runtime';
import { useStudioStore } from '../../store/useStudioStore';
import { hasDragType } from '../../ui/dragTypes';
import { importVideoFiles } from '../../ui/mediaImport';
import { trackPointerDrag } from '../../utils/pointerDrag';
import { KeystrokeHud } from './KeystrokeHud';

/**
 * The 16:9 preview. The RenderEngine owns the canvases inside the host element; React provides
 * the letterboxed frame and the UI layered on top (Before/After divider).
 */
export function PreviewViewport() {
  const hostRef = useRef<HTMLDivElement>(null);
  const beforeAfter = useStudioStore((state) => state.beforeAfter);
  const [fileOver, setFileOver] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    renderEngine.mount(host);
    return () => renderEngine.unmount();
  }, []);

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-6 @container-size">
      <div
        onDragOver={(event) => {
          if (!hasDragType(event, 'Files')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setFileOver(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFileOver(false);
        }}
        onDrop={(event) => {
          if (event.dataTransfer.files.length === 0) return;
          event.preventDefault();
          setFileOver(false);
          void importVideoFiles(Array.from(event.dataTransfer.files), { addToTimeline: true });
        }}
        className="relative aspect-video w-[min(100cqw,calc(100cqh*16/9))] overflow-hidden rounded-[3px] bg-black ring-1 ring-line"
      >
        <div
          ref={hostRef}
          role="button"
          tabIndex={0}
          aria-label="Preview. Click to play or pause."
          onClick={() => playback.toggle()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') playback.toggle();
          }}
          className="absolute inset-0 cursor-pointer"
        />
        {beforeAfter.enabled ? <BeforeAfterDivider split={beforeAfter.split} /> : null}
        <KeystrokeHud />
        {fileOver ? (
          <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/65 ring-2 ring-accent-cyan ring-inset backdrop-blur-sm">
            <div className="flex flex-col items-center gap-2 text-center">
              <Upload size={22} strokeWidth={1.5} className="text-accent-cyan" />
              <span className="text-sm font-medium text-ink">Drop to import and add to the timeline</span>
              <span className="text-2xs text-ink-subtle">MP4, WebM or MOV</span>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function BeforeAfterDivider({ split }: { split: number }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const setSplit = useStudioStore((state) => state.setBeforeAfterSplit);
  const percent = split * 100;

  const splitAt = (clientX: number) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0) setSplit((clientX - rect.left) / rect.width);
  };

  return (
    <div ref={frameRef} className="pointer-events-none absolute inset-0">
      <div
        className="absolute inset-y-0 w-px -translate-x-1/2 bg-white/90 shadow-[0_0_8px_rgba(0,0,0,0.6)]"
        style={{ left: `${percent}%` }}
      />
      <span
        className="absolute top-3 -translate-x-full rounded bg-black/60 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-white/90 backdrop-blur-sm"
        style={{ left: `calc(${percent}% - 8px)` }}
      >
        RAW
      </span>
      <span
        className="absolute top-3 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-white/90 backdrop-blur-sm"
        style={{ left: `calc(${percent}% + 8px)` }}
      >
        GRADED
      </span>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Before and after split position"
        aria-valuemin={2}
        aria-valuemax={98}
        aria-valuenow={Math.round(percent)}
        aria-valuetext={`${Math.round(percent)}% raw`}
        onPointerDown={(event) => {
          event.stopPropagation();
          trackPointerDrag(event, { threshold: 0, onMove: ({ clientX }) => splitAt(clientX) });
        }}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 0.1 : 0.02;
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            event.stopPropagation();
            setSplit(split + (event.key === 'ArrowLeft' ? -step : step));
          }
        }}
        className="pointer-events-auto absolute top-1/2 grid size-8 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize place-items-center rounded-full bg-white text-black shadow-elevated"
        style={{ left: `${percent}%` }}
      >
        <ChevronsLeftRight size={16} strokeWidth={2} />
      </div>
    </div>
  );
}
