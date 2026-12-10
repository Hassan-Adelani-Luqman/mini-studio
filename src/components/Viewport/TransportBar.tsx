import { Pause, Play, SkipBack } from 'lucide-react';
import { useRef } from 'react';
import { playback } from '../../engine/runtime';
import { usePlaybackState, usePlayheadText } from '../../hooks/usePlayback';
import { useStudioStore } from '../../store/useStudioStore';
import { formatTimecode } from '../../utils/timecode';
import { getTimelineDuration } from '../../utils/timelineMath';

/** Transport controls under the preview. The timecode updates via a DOM ref, not React state. */
export function TransportBar() {
  const { isPlaying } = usePlaybackState();
  const duration = useStudioStore((state) => getTimelineDuration(state.doc));
  const timecodeRef = useRef<HTMLSpanElement>(null);
  usePlayheadText(timecodeRef, formatTimecode);

  return (
    <div
      className="flex h-11 shrink-0 items-center gap-1 border-t border-line bg-panel px-3"
      aria-label="Transport"
    >
      <button
        type="button"
        aria-label="Jump to start"
        onClick={() => playback.jumpToStart()}
        className="grid size-8 place-items-center rounded-md text-ink-muted hover:bg-elevated hover:text-ink"
      >
        <SkipBack size={16} strokeWidth={1.5} />
      </button>
      <button
        type="button"
        aria-label={isPlaying ? 'Pause' : 'Play'}
        onClick={() => playback.toggle()}
        className="grid size-8 place-items-center rounded-md text-ink hover:bg-elevated"
      >
        {isPlaying ? <Pause size={16} strokeWidth={1.5} /> : <Play size={16} strokeWidth={1.5} />}
      </button>
      <div className="ml-3 flex items-baseline gap-1.5 text-xs">
        <span ref={timecodeRef} className="timecode text-ink" />
        <span className="text-ink-faint">/</span>
        <span className="timecode text-ink-subtle">{formatTimecode(duration)}</span>
      </div>
    </div>
  );
}
