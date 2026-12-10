/** Small still frames for clip blocks and the media bin, generated once and cached. */
import type { MediaAsset } from '../types/studio';
import { renderProceduralFrame } from './proceduralScenes';

export const THUMBNAIL_WIDTH = 192;
export const THUMBNAIL_HEIGHT = 108;
/** Source time used for a procedural scene's thumbnail (a representative moment). */
const PROCEDURAL_THUMBNAIL_TIME = 3;

const cache = new Map<string, string>();

/** A data URL thumbnail for an asset, or null when none can be made (e.g. no DOM). */
export function getAssetThumbnail(asset: MediaAsset): string | null {
  if (asset.type === 'local-video') return asset.posterUrl ?? null;
  const cached = cache.get(asset.proceduralId);
  if (cached) return cached;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = THUMBNAIL_WIDTH;
  canvas.height = THUMBNAIL_HEIGHT;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  renderProceduralFrame(ctx, asset.proceduralId, PROCEDURAL_THUMBNAIL_TIME, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT);
  const url = canvas.toDataURL('image/jpeg', 0.82);
  cache.set(asset.proceduralId, url);
  return url;
}
