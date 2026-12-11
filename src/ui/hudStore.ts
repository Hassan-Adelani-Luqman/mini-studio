/** The keystroke HUD's current message (PROJECT_SPEC FR-6.4). Shown for 1.4s per shortcut. */
import { create } from 'zustand';

export const HUD_DURATION_MS = 1400;

export interface HudMessage {
  /** Changes on every shortcut so the pop-in animation restarts. */
  id: number;
  keycaps: string[];
  label: string;
  detail?: string;
  profile: string;
}

interface HudState {
  message: HudMessage | null;
}

export const useHudStore = create<HudState>()(() => ({ message: null }));

let counter = 0;
let timer: number | undefined;

export function showHud(message: Omit<HudMessage, 'id'>): void {
  counter += 1;
  useHudStore.setState({ message: { ...message, id: counter } });
  window.clearTimeout(timer);
  timer = window.setTimeout(() => useHudStore.setState({ message: null }), HUD_DURATION_MS);
}
