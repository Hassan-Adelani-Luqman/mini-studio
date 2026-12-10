import {
  Delete,
  Magnet,
  Maximize2,
  MousePointer2,
  Scissors,
  SeparatorVertical,
  Trash,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import { useShortcutLabel } from '../../hooks/useShortcutLabel';
import { useStudioStore } from '../../store/useStudioStore';
import { splitAtPlayhead } from '../../ui/editActions';
import { fitTimelineToView } from '../../ui/timelineViewport';
import { clamp } from '../../utils/math';
import { ZOOM_MAX, ZOOM_MIN } from '../../utils/timelineMath';
import { IconButton, ToolbarDivider } from '../ui/IconButton';

const ICON = { size: 15, strokeWidth: 1.5 } as const;
const SLIDER_STEPS = 1000;
const ZOOM_RATIO = Math.log(ZOOM_MAX / ZOOM_MIN);

/** Logarithmic zoom slider mapping, so each step feels the same at any zoom. */
function zoomToSlider(pxPerSecond: number): number {
  return Math.round((Math.log(clamp(pxPerSecond, ZOOM_MIN, ZOOM_MAX) / ZOOM_MIN) / ZOOM_RATIO) * SLIDER_STEPS);
}

function sliderToZoom(value: number): number {
  return ZOOM_MIN * Math.exp((value / SLIDER_STEPS) * ZOOM_RATIO);
}

export function TimelineToolbar() {
  const activeTool = useStudioStore((state) => state.activeTool);
  const snapEnabled = useStudioStore((state) => state.snapEnabled);
  const pxPerSecond = useStudioStore((state) => state.pxPerSecond);
  const hasSelection = useStudioStore((state) => state.selection.type !== null);
  const clipSelected = useStudioStore((state) => state.selection.type === 'clip');
  const setActiveTool = useStudioStore((state) => state.setActiveTool);
  const toggleSnap = useStudioStore((state) => state.toggleSnap);
  const setPxPerSecond = useStudioStore((state) => state.setPxPerSecond);
  const zoomStep = useStudioStore((state) => state.zoomStep);
  const deleteSelection = useStudioStore((state) => state.deleteSelection);

  const shortcuts = {
    select: useShortcutLabel('toolSelect'),
    razor: useShortcutLabel('toolRazor'),
    split: useShortcutLabel('splitAtPlayhead'),
    remove: useShortcutLabel('deleteSelected'),
    ripple: useShortcutLabel('rippleDelete'),
    snap: useShortcutLabel('toggleSnap'),
    zoomIn: useShortcutLabel('zoomIn'),
    zoomOut: useShortcutLabel('zoomOut'),
    fit: useShortcutLabel('fitTimeline'),
  };

  return (
    <div
      role="toolbar"
      aria-label="Timeline tools"
      className="flex h-9 shrink-0 items-center gap-0.5 border-b border-line px-2"
    >
      <IconButton
        size="sm"
        label="Selection tool"
        shortcut={shortcuts.select}
        pressed={activeTool === 'select'}
        icon={<MousePointer2 {...ICON} />}
        tooltipAlign="start"
        onClick={() => setActiveTool('select')}
      />
      <IconButton
        size="sm"
        label="Razor tool"
        shortcut={shortcuts.razor}
        pressed={activeTool === 'razor'}
        icon={<Scissors {...ICON} />}
        onClick={() => setActiveTool('razor')}
      />
      <ToolbarDivider />
      <IconButton
        size="sm"
        label="Split clip at playhead"
        shortcut={shortcuts.split}
        icon={<SeparatorVertical {...ICON} />}
        onClick={splitAtPlayhead}
      />
      <IconButton
        size="sm"
        label="Delete selected (leave gap)"
        shortcut={shortcuts.remove}
        disabled={!hasSelection}
        icon={<Trash {...ICON} />}
        onClick={() => deleteSelection()}
      />
      <IconButton
        size="sm"
        label="Ripple delete (close gap)"
        shortcut={shortcuts.ripple}
        disabled={!clipSelected}
        icon={<Delete {...ICON} />}
        onClick={() => deleteSelection({ ripple: true })}
      />
      <ToolbarDivider />
      <IconButton
        size="sm"
        label={snapEnabled ? 'Magnetic snapping on' : 'Magnetic snapping off'}
        shortcut={shortcuts.snap}
        pressed={snapEnabled}
        icon={<Magnet {...ICON} />}
        onClick={toggleSnap}
      />

      <div className="ml-auto flex items-center gap-1">
        <IconButton
          size="sm"
          label="Zoom out"
          shortcut={shortcuts.zoomOut}
          icon={<ZoomOut {...ICON} />}
          onClick={() => zoomStep(-1)}
        />
        <input
          type="range"
          aria-label="Timeline zoom"
          aria-valuetext={`${Math.round(pxPerSecond)} pixels per second`}
          min={0}
          max={SLIDER_STEPS}
          value={zoomToSlider(pxPerSecond)}
          onChange={(event) => setPxPerSecond(sliderToZoom(Number(event.target.value)))}
          className="studio-range w-28"
          style={{ '--range-fill': `${(zoomToSlider(pxPerSecond) / SLIDER_STEPS) * 100}%` } as CSSProperties}
        />
        <IconButton
          size="sm"
          label="Zoom in"
          shortcut={shortcuts.zoomIn}
          icon={<ZoomIn {...ICON} />}
          onClick={() => zoomStep(1)}
        />
        <IconButton
          size="sm"
          label="Fit timeline to view"
          shortcut={shortcuts.fit}
          icon={<Maximize2 {...ICON} />}
          tooltipAlign="end"
          onClick={fitTimelineToView}
        />
      </div>
    </div>
  );
}
