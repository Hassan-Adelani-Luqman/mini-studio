import { Check, Clapperboard, Download, ImageDown, LoaderCircle, Pause, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { OUTPUT_HEIGHT, OUTPUT_WIDTH } from '../../engine/compositing';
import {
  EXPORT_FPS,
  VideoExportJob,
  estimateRemaining,
  exportSnapshot,
  pickRecorderFormat,
  snapshotFileName,
  videoExportFileName,
  type RecorderFormat,
} from '../../engine/exporter';
import { playback, renderEngine } from '../../engine/runtime';
import { studioStore, useStudioStore } from '../../store/useStudioStore';
import { downloadBlob, formatBytes } from '../../ui/download';
import { showToast } from '../../ui/toastStore';
import { formatSeconds, formatTimecode } from '../../utils/timecode';
import { getTimelineDuration } from '../../utils/timelineMath';
import { Modal } from '../ui/Modal';
import { PanelButton } from '../ui/PanelParts';

type RenderState =
  | { kind: 'idle' }
  | { kind: 'rendering'; progress: number; time: number; paused: boolean }
  | { kind: 'done'; blob: Blob; fileName: string }
  | { kind: 'error'; message: string };

/** Export dialog (PROJECT_SPEC FR-8.2): PNG snapshot of the current frame, or a real-time video render. */
export function ExportModal() {
  const closeModal = useStudioStore((state) => state.closeModal);
  const duration = useStudioStore((state) => getTimelineDuration(state.doc));
  const [format] = useState<RecorderFormat | null>(() => pickRecorderFormat());
  const [render, setRender] = useState<RenderState>({ kind: 'idle' });
  const [snapshotTime] = useState(() => playback.getTime());
  const jobRef = useRef<VideoExportJob | null>(null);

  // Closing the dialog (or leaving the app) cancels a render in progress.
  useEffect(() => () => jobRef.current?.cancel(), []);

  const saveSnapshot = async () => {
    const blob = await exportSnapshot(renderEngine, snapshotTime);
    if (!blob) {
      showToast("The preview isn't ready yet. Try again in a moment.", { tone: 'warning' });
      return;
    }
    downloadBlob(snapshotFileName(snapshotTime), blob);
    showToast(`Saved ${snapshotFileName(snapshotTime)} (${formatBytes(blob.size)}).`, { tone: 'success' });
  };

  const startRender = () => {
    if (!format) return;
    const job = new VideoExportJob(
      { engine: renderEngine, playback, store: studioStore },
      {
        onProgress: (progress, time) =>
          setRender((current) => (current.kind === 'rendering' ? { ...current, progress, time } : current)),
        onPausedChange: (paused) =>
          setRender((current) => (current.kind === 'rendering' ? { ...current, paused } : current)),
        onComplete: (blob, completedFormat) => {
          jobRef.current = null;
          const fileName = videoExportFileName(completedFormat);
          downloadBlob(fileName, blob);
          setRender({ kind: 'done', blob, fileName });
        },
        onError: (message) => {
          jobRef.current = null;
          setRender({ kind: 'error', message });
        },
      },
    );
    jobRef.current = job;
    setRender({ kind: 'rendering', progress: 0, time: 0, paused: false });
    job.start(format);
  };

  const cancelRender = () => {
    jobRef.current?.cancel();
    jobRef.current = null;
    setRender({ kind: 'idle' });
  };

  const rendering = render.kind === 'rendering';

  return (
    <Modal
      labelledBy="export-title"
      onClose={() => {
        if (rendering) cancelRender();
        closeModal();
      }}
      className="w-full max-w-[560px]"
    >
      <div className="flex items-center gap-3 border-b border-line px-6 py-4">
        <h2 id="export-title" className="text-sm font-semibold text-ink">
          Export
        </h2>
        <span className="text-2xs text-ink-faint">
          {OUTPUT_WIDTH}×{OUTPUT_HEIGHT} · everything stays on your device
        </span>
        <button
          type="button"
          aria-label="Close export"
          onClick={() => {
            if (rendering) cancelRender();
            closeModal();
          }}
          className="ml-auto grid size-8 place-items-center rounded-md text-ink-subtle hover:bg-elevated hover:text-ink"
        >
          <X size={16} />
        </button>
      </div>

      <div className="space-y-3 p-6">
        <section className="flex items-center gap-4 rounded-lg bg-elevated/60 p-4 ring-1 ring-line">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-app text-ink-muted ring-1 ring-line">
            <ImageDown size={18} strokeWidth={1.5} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-semibold text-ink">Snapshot PNG</h3>
            <p className="mt-0.5 text-2xs text-ink-subtle">
              The graded frame at <span className="timecode text-ink-muted">{formatTimecode(snapshotTime)}</span>, with
              overlays, at full resolution.
            </p>
          </div>
          <PanelButton disabled={rendering || duration <= 0} icon={<Download size={13} />} onClick={() => void saveSnapshot()} data-autofocus>
            Save PNG
          </PanelButton>
        </section>

        <section className="rounded-lg bg-elevated/60 p-4 ring-1 ring-line">
          <div className="flex items-center gap-4">
            <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-app text-ink-muted ring-1 ring-line">
              <Clapperboard size={18} strokeWidth={1.5} />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-xs font-semibold text-ink">Render Video</h3>
              <p className="mt-0.5 text-2xs text-ink-subtle">
                {format
                  ? `${format.label} · ${EXPORT_FPS} fps · ${formatSeconds(duration)} · renders in real time, silent`
                  : "This browser can't record video from a canvas. Try a recent Chrome, Edge, Firefox or Safari."}
              </p>
            </div>
            {rendering ? (
              <PanelButton tone="ghost" onClick={cancelRender}>
                Cancel
              </PanelButton>
            ) : (
              <PanelButton tone="primary" disabled={!format || duration <= 0} icon={<Clapperboard size={13} />} onClick={startRender}>
                {render.kind === 'done' ? 'Render Again' : 'Render'}
              </PanelButton>
            )}
          </div>

          {render.kind === 'rendering' ? (
            <div className="mt-4" aria-live="polite">
              <div
                role="progressbar"
                aria-label="Render progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(render.progress * 100)}
                className="h-1.5 overflow-hidden rounded-full bg-app ring-1 ring-line"
              >
                <div
                  className="h-full rounded-full bg-ink transition-[width] duration-200"
                  style={{ width: `${Math.round(render.progress * 100)}%` }}
                />
              </div>
              <div className="mt-2 flex items-center gap-2 text-2xs text-ink-subtle">
                {render.paused ? (
                  <>
                    <Pause size={12} className="text-warning" />
                    <span className="text-warning">Paused while the tab is hidden. Come back to continue.</span>
                  </>
                ) : (
                  <>
                    <LoaderCircle size={12} className="animate-spin text-accent-cyan" />
                    <span className="timecode text-ink-muted">
                      {formatTimecode(render.time)} / {formatTimecode(duration)}
                    </span>
                    <span>· about {Math.ceil(estimateRemaining(render.progress, duration))}s left</span>
                  </>
                )}
                <span className="ml-auto">{Math.round(render.progress * 100)}%</span>
              </div>
              <p className="mt-1 text-[10px] text-ink-faint">Keep this tab visible while it renders.</p>
            </div>
          ) : null}

          {render.kind === 'done' ? (
            <div className="mt-4 flex items-center gap-2 rounded-md bg-overlay-selected/10 px-3 py-2 text-2xs text-ink ring-1 ring-overlay-selected/30">
              <Check size={13} className="text-overlay-selected" />
              <span className="min-w-0 flex-1 truncate">
                Saved {render.fileName} ({formatBytes(render.blob.size)})
              </span>
              <PanelButton size="sm" tone="ghost" icon={<Download size={12} />} onClick={() => downloadBlob(render.fileName, render.blob)}>
                Download Again
              </PanelButton>
            </div>
          ) : null}

          {render.kind === 'error' ? (
            <p role="alert" className="mt-4 rounded-md bg-danger/10 px-3 py-2 text-2xs text-danger ring-1 ring-danger/30">
              {render.message}
            </p>
          ) : null}
        </section>
      </div>
    </Modal>
  );
}
