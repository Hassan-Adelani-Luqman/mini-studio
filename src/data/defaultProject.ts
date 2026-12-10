/**
 * The demo project shown on first load and after "Reset Demo Project": three procedural clips,
 * one cross-dissolve, one lower third. No network media, so it is ready immediately.
 */
import type { ProceduralMediaAsset, TimelineDocument } from '../types/studio';

/** Procedural sources are generated, so any length works; 20s leaves generous trim handles. */
const PROCEDURAL_SOURCE_DURATION = 20;

export const DEMO_ASSETS: readonly ProceduralMediaAsset[] = [
  {
    id: 'asset-golden-coast',
    type: 'procedural',
    proceduralId: 'scene-golden-coast',
    name: 'Golden Coast',
    duration: PROCEDURAL_SOURCE_DURATION,
    width: 1280,
    height: 720,
    accentColor: '#F59E0B',
  },
  {
    id: 'asset-neon-city',
    type: 'procedural',
    proceduralId: 'scene-neon-city',
    name: 'Neon City',
    duration: PROCEDURAL_SOURCE_DURATION,
    width: 1280,
    height: 720,
    accentColor: '#E879F9',
  },
  {
    id: 'asset-studio-voice',
    type: 'procedural',
    proceduralId: 'scene-studio-voice',
    name: 'Studio Voice',
    duration: PROCEDURAL_SOURCE_DURATION,
    width: 1280,
    height: 720,
    accentColor: '#818CF8',
  },
  {
    id: 'asset-editorial-arch',
    type: 'procedural',
    proceduralId: 'scene-editorial-arch',
    name: 'Editorial Arch',
    duration: PROCEDURAL_SOURCE_DURATION,
    width: 1280,
    height: 720,
    accentColor: '#D6D3D1',
  },
];

/** Default in-point and length for procedural clips added to the timeline. */
export const PROCEDURAL_CLIP_SOURCE_START = 2;
export const PROCEDURAL_CLIP_DURATION = 6;

/** A fresh copy of the demo timeline (callers may freeze or keep it). */
export function createDefaultDocument(): TimelineDocument {
  return {
    clips: [
      {
        id: 'clip-golden-coast',
        assetId: 'asset-golden-coast',
        name: 'Golden Coast',
        startTime: 0,
        duration: PROCEDURAL_CLIP_DURATION,
        sourceStart: PROCEDURAL_CLIP_SOURCE_START,
        color: { presetId: 'golden-hour', intensity: 0.7, overrides: {} },
      },
      {
        id: 'clip-neon-city',
        assetId: 'asset-neon-city',
        name: 'Neon City',
        startTime: 6,
        duration: PROCEDURAL_CLIP_DURATION,
        sourceStart: PROCEDURAL_CLIP_SOURCE_START,
        color: { presetId: 'cyber-cool', intensity: 0.8, overrides: {} },
      },
      {
        id: 'clip-studio-voice',
        assetId: 'asset-studio-voice',
        name: 'Studio Voice',
        startTime: 12,
        duration: PROCEDURAL_CLIP_DURATION,
        sourceStart: PROCEDURAL_CLIP_SOURCE_START,
        color: { presetId: 'original', intensity: 1, overrides: {} },
      },
    ],
    transitions: [
      {
        id: 'transition-coast-to-city',
        fromClipId: 'clip-golden-coast',
        toClipId: 'clip-neon-city',
        type: 'cross-dissolve',
        duration: 1,
      },
    ],
    overlays: [
      {
        id: 'overlay-intro-lower-third',
        template: 'lower-third',
        startTime: 0.8,
        duration: 4.2,
        title: 'Mini Studio',
        subtitle: 'Real-time grades, transitions & keymaps',
        accentColor: '#6366F1',
        position: 'bottom-left',
        scale: 1,
        fadeIn: 0.45,
        fadeOut: 0.4,
      },
    ],
  };
}
