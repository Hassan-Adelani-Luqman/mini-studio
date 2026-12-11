import { useStudioStore } from '../../store/useStudioStore';
import { useHudStore } from '../../ui/hudStore';

/**
 * On-screen keystroke HUD (PROJECT_SPEC FR-6.4): key caps, action and keymap for 1.4s after each
 * shortcut, e.g. [⌘] [K]  Split Clip at Playhead  •  Premiere Pro. Re-keyed per message so the
 * animation restarts on every press.
 */
export function KeystrokeHud() {
  const message = useHudStore((state) => state.message);
  const enabled = useStudioStore((state) => state.hudEnabled);
  if (!message || !enabled) return null;

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-5 flex justify-center" aria-live="off">
      <div
        key={message.id}
        className="hud-pop flex items-center gap-3 rounded-full bg-black/55 py-2 pr-4 pl-2.5 text-xs text-white shadow-elevated ring-1 ring-white/15 backdrop-blur-md"
      >
        <span className="flex items-center gap-1">
          {message.keycaps.map((cap, index) => (
            <kbd
              key={`${cap}-${index}`}
              className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-b-2 border-white/25 bg-white/10 px-1.5 font-mono text-[11px] leading-none"
            >
              {cap}
            </kbd>
          ))}
        </span>
        <span className="font-medium">{message.label}</span>
        {message.detail ? <span className="text-white/70">{message.detail}</span> : null}
        <span className="text-white/35">•</span>
        <span className="text-white/60">{message.profile}</span>
      </div>
    </div>
  );
}
