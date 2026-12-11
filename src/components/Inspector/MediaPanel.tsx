import { LoaderCircle, Plus, Upload } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { ACCEPTED_VIDEO_TYPES } from '../../engine/mediaManager';
import { getAssetThumbnail } from '../../engine/thumbnails';
import { useStudioStore } from '../../store/useStudioStore';
import type { MediaAsset } from '../../types/studio';
import { ASSET_DRAG_TYPE, hasDragType } from '../../ui/dragTypes';
import { importVideoFiles, useImportStore } from '../../ui/mediaImport';
import { formatSeconds } from '../../utils/timecode';
import { PanelSection } from '../ui/PanelParts';

/** Media bin (PROJECT_SPEC FR-1): built-in demo scenes, imported videos, and the importer. */
export function MediaPanel() {
  const assets = useStudioStore((state) => state.assets);
  const demo = assets.filter((asset) => asset.type === 'procedural');
  const imported = assets.filter((asset) => asset.type === 'local-video');

  return (
    <div>
      <ImportDropZone />
      {imported.length > 0 ? (
        <PanelSection title="Imported">
          <AssetGrid assets={imported} />
        </PanelSection>
      ) : null}
      <PanelSection title="Demo scenes">
        <p className="mb-3 text-2xs leading-relaxed text-ink-faint">
          Generated in your browser: no downloads, seek to any frame. Click to add to the end of the
          timeline, or drag onto the video track.
        </p>
        <AssetGrid assets={demo} />
      </PanelSection>
    </div>
  );
}

function ImportDropZone() {
  const inputRef = useRef<HTMLInputElement>(null);
  const pending = useImportStore((state) => state.pending);
  const [over, setOver] = useState(false);

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setOver(false);
    void importVideoFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <PanelSection>
      <div
        role="button"
        tabIndex={0}
        aria-label="Import video files"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(event) => {
          if (!hasDragType(event, 'Files')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border border-dashed px-4 py-5 text-center transition-colors ${
          over ? 'border-accent-cyan bg-accent-cyan/10' : 'border-line-strong hover:border-white/30 hover:bg-elevated/40'
        }`}
      >
        {pending.length > 0 ? (
          <>
            <LoaderCircle size={18} strokeWidth={1.5} className="animate-spin text-accent-cyan" />
            <span className="text-xs text-ink">Reading {pending[0]}…</span>
          </>
        ) : (
          <>
            <Upload size={18} strokeWidth={1.5} className="text-ink-subtle" />
            <span className="text-xs text-ink">Drop videos here or browse</span>
            <span className="text-2xs text-ink-faint">MP4, WebM or MOV · stays on your device · audio muted</span>
          </>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPTED_VIDEO_TYPES}
        aria-label="Choose video files"
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void importVideoFiles(files);
        }}
      />
    </PanelSection>
  );
}

function AssetGrid({ assets }: { assets: readonly MediaAsset[] }) {
  const addClipFromAsset = useStudioStore((state) => state.addClipFromAsset);
  return (
    <div className="grid grid-cols-2 gap-2">
      {assets.map((asset) => {
        const thumbnail = getAssetThumbnail(asset);
        return (
          <button
            key={asset.id}
            type="button"
            draggable
            aria-label={`Add ${asset.name} to the timeline`}
            onMouseDown={(event) => event.preventDefault()}
            onDragStart={(event) => {
              event.dataTransfer.setData(ASSET_DRAG_TYPE, asset.id);
              event.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={() => addClipFromAsset(asset.id)}
            className="group overflow-hidden rounded-lg bg-elevated text-left ring-1 ring-line hover:ring-line-strong"
          >
            <span className="relative block aspect-video w-full bg-black">
              {thumbnail ? (
                <img src={thumbnail} alt="" draggable={false} className="size-full object-cover" />
              ) : null}
              <span className="absolute inset-x-0 top-0 h-[3px]" style={{ backgroundColor: asset.accentColor }} />
              <span className="absolute inset-0 grid place-items-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                <span className="flex items-center gap-1 rounded-full bg-ink px-2 py-0.5 text-[10px] font-semibold text-app">
                  <Plus size={11} strokeWidth={2.5} /> Add
                </span>
              </span>
            </span>
            <span className="block truncate px-2 pt-1.5 text-xs font-medium text-ink">{asset.name}</span>
            <span className="block px-2 pb-1.5 text-[10px] text-ink-faint">
              {asset.type === 'procedural'
                ? 'Demo scene'
                : `${formatSeconds(asset.duration)} · ${asset.width}×${asset.height}`}
            </span>
          </button>
        );
      })}
    </div>
  );
}
