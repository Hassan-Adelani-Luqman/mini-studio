/** Built-in overlay element templates (PROJECT_SPEC FR-5.1). */
import type { OverlayElement, OverlayPosition, OverlayTemplateType } from '../types/studio';

export const OVERLAY_SCALE_MIN = 0.6;
export const OVERLAY_SCALE_MAX = 1.5;
export const OVERLAY_FADE_MAX = 2;

export interface ElementTemplate {
  type: OverlayTemplateType;
  label: string;
  description: string;
  defaults: Omit<OverlayElement, 'id' | 'template' | 'startTime'>;
}

export const ELEMENT_TEMPLATES: readonly ElementTemplate[] = [
  {
    type: 'lower-third',
    label: 'Lower Third',
    description: 'Name and role banner with an accent bar.',
    defaults: {
      duration: 4,
      title: 'Alex Rivera',
      subtitle: 'Voice Director',
      accentColor: '#6366F1',
      position: 'bottom-left',
      scale: 1,
      fadeIn: 0.45,
      fadeOut: 0.4,
    },
  },
  {
    type: 'title-card',
    label: 'Title Card',
    description: 'Centered headline and subtitle that scales in.',
    defaults: {
      duration: 3.5,
      title: 'Chapter One',
      subtitle: 'The first take',
      accentColor: '#F4F4F6',
      position: 'center',
      scale: 1,
      fadeIn: 0.6,
      fadeOut: 0.5,
    },
  },
  {
    type: 'callout-badge',
    label: 'Callout Badge',
    description: 'Floating pill tag with a status dot.',
    defaults: {
      duration: 3,
      title: 'AI VOICE ENABLED',
      accentColor: '#10B981',
      position: 'top-right',
      scale: 1,
      fadeIn: 0.3,
      fadeOut: 0.3,
    },
  },
  {
    type: 'caption-bar',
    label: 'Caption Bar',
    description: 'Subtitle pill at the lower safe margin.',
    defaults: {
      duration: 3,
      title: 'Every frame, graded in real time.',
      accentColor: '#38BDF8',
      position: 'bottom-center',
      scale: 1,
      fadeIn: 0.25,
      fadeOut: 0.25,
    },
  },
];

export const OVERLAY_POSITIONS: readonly { id: OverlayPosition; label: string }[] = [
  { id: 'top-left', label: 'Top Left' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'center', label: 'Center' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'bottom-center', label: 'Bottom Center' },
];

export function getElementTemplate(type: OverlayTemplateType): ElementTemplate {
  const template = ELEMENT_TEMPLATES.find((candidate) => candidate.type === type);
  if (!template) throw new Error(`Unknown overlay template: ${type}`);
  return template;
}

export function createOverlayFromTemplate(
  type: OverlayTemplateType,
  startTime: number,
  id: string,
): OverlayElement {
  const { defaults } = getElementTemplate(type);
  return { ...defaults, id, template: type, startTime: Math.max(0, startTime) };
}
