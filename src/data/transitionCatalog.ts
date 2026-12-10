/** Display metadata for transition types (timeline badges and the Transitions inspector). */
import type { TransitionType } from '../types/studio';

export interface TransitionInfo {
  type: TransitionType;
  label: string;
  description: string;
}

export const TRANSITIONS: readonly TransitionInfo[] = [
  { type: 'none', label: 'Hard cut', description: 'Straight cut on the seam.' },
  { type: 'cross-dissolve', label: 'Cross dissolve', description: 'Smooth crossfade between shots.' },
  { type: 'dip-to-black', label: 'Dip to black', description: 'Fade out to black, then in.' },
  { type: 'dip-to-white', label: 'Dip to white', description: 'Flash through white.' },
  { type: 'wipe-left', label: 'Wipe left', description: 'Soft-edged wipe from the right.' },
  { type: 'zoom-blur', label: 'Zoom blur', description: 'Punch-in with radial blur.' },
];

export const TRANSITION_LABEL = Object.fromEntries(
  TRANSITIONS.map((info) => [info.type, info.label]),
) as Record<TransitionType, string>;
