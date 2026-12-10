import {
  Columns2,
  Cpu,
  FastForward,
  Pause,
  Play,
  Repeat,
  Rewind,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
} from 'lucide-react';
import { useRef, useSyncExternalStore } from 'react';
import { playback, renderEngine } from '../../engine/runtime';
import { usePlaybackState, usePlayheadText } from '../../hooks/usePlayback';
import { useShortcutLabel } from '../../hooks/useShortcutLabel';
import { useStudioStore } from '../../store/useStudioStore';
import { formatTimecode } from '../../utils/timecode';
import { getTimelineDuration } from '../../utils/timelineMath';
import { IconButton, ToolbarDivider } from '../ui/IconButton';
import { Tooltip } from '../ui/Tooltip';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

const subscribeRenderer = (onChange: () => void) => renderEngine.subscribeRenderer(onChange);
const getRenderer = () => renderEngine.rendererKind;

/** Transport under the preview. The timecode is written straight to the DOM, never via React state. */
export function TransportBar() {
  const { isPlaying, speed } = usePlaybackState();
  const duration = useStudioStore((state) => getTimelineDuration(state.doc));
  const beforeAfterEnabled = useStudioStore((state) => state.beforeAfter.enabled);
  const loopEnabled = useStudioStore((state) => state.loopEnabled);
  const toggleBeforeAfter = useStudioStore((state) => state.toggleBeforeAfter);
  const toggleLoop = useStudioStore((state) => state.toggleLoop);
  const renderer = useSyncExternalStore(subscribeRenderer, getRenderer, getRenderer);

  const playShortcut = useShortcutLabel('playPause');
  const stepBackShortcut = useShortcutLabel('stepBackFrame');
  const stepForwardShortcut = useShortcutLabel('stepForwardFrame');
  const beforeAfterShortcut = useShortcutLabel('toggleBeforeAfter');

  const timecodeRef = useRef<HTMLSpanElement>(null);
  usePlayheadText(timecodeRef, formatTimecode);

  return (
    <div
      className="flex h-11 shrink-0 items-center gap-0.5 border-t border-line bg-panel px-3"
      aria-label="Transport"
    >
      <IconButton label="Jump to start" icon={<SkipBack {...ICON} />} tooltipAlign="start" onClick={() => playback.jumpToStart()} />
      <IconButton label="Step back one frame" shortcut={stepBackShortcut} icon={<StepBack {...ICON} />} onClick={() => playback.stepFrames(-1)} />
      <IconButton
        label={isPlaying ? 'Pause' : 'Play'}
        shortcut={playShortcut}
        icon={isPlaying ? <Pause {...ICON} /> : <Play {...ICON} />}
        className="!text-ink"
        onClick={() => playback.toggle()}
      />
      <IconButton label="Step forward one frame" shortcut={stepForwardShortcut} icon={<StepForward {...ICON} />} onClick={() => playback.stepFrames(1)} />
      <IconButton label="Jump to end" icon={<SkipForward {...ICON} />} onClick={() => playback.jumpToEnd()} />

      <div className="ml-3 flex items-baseline gap-1.5 text-xs">
        <span ref={timecodeRef} className="timecode text-ink" aria-label="Current time" />
        <span className="text-ink-faint">/</span>
        <span className="timecode text-ink-subtle" aria-label="Duration">
          {formatTimecode(duration)}
        </span>
      </div>

      {isPlaying && speed !== 1 ? (
        <span
          className="ml-2 flex items-center gap-1 rounded-full bg-accent-indigo/15 px-2 py-0.5 font-mono text-2xs font-semibold text-accent-indigo ring-1 ring-accent-indigo/30"
          aria-label={`Shuttle speed ${speed > 0 ? '' : 'reverse '}${Math.abs(speed)}x`}
        >
          {speed > 0 ? <FastForward size={11} strokeWidth={2} /> : <Rewind size={11} strokeWidth={2} />}
          {Math.abs(speed)}×
        </span>
      ) : null}

      <div className="ml-auto flex items-center gap-0.5">
        {renderer ? (
          <Tooltip
            label={renderer === 'webgl2' ? 'GPU compositor (WebGL2)' : 'Canvas 2D fallback renderer'}
            align="end"
          >
            <span className="mr-2 flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] tracking-wide text-ink-faint uppercase ring-1 ring-line">
              <Cpu size={10} strokeWidth={1.75} />
              {renderer === 'webgl2' ? 'WebGL2' : 'Canvas'}
            </span>
          </Tooltip>
        ) : null}
        <ToolbarDivider />
        <IconButton
          label="Before / after split"
          shortcut={beforeAfterShortcut}
          pressed={beforeAfterEnabled}
          icon={<Columns2 {...ICON} />}
          onClick={toggleBeforeAfter}
        />
        <IconButton
          label="Loop playback"
          pressed={loopEnabled}
          icon={<Repeat {...ICON} />}
          tooltipAlign="end"
          onClick={toggleLoop}
        />
      </div>
    </div>
  );
}
