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

const posterImages = new Map<string, Promise<HTMLImageElement>>();

function loadPoster(url: string): Promise<HTMLImageElement> {
  let pending = posterImages.get(url);
  if (!pending) {
    const image = new Image();
    image.src = url;
    pending = image.decode().then(() => image);
    posterImages.set(url, pending);
  }
  return pending;
}

/**
 * Draws a still of a clip's source at `sourceTime` into `canvas` (procedural scenes render the
 * exact frame; imported videos use their poster). Resolves false when nothing could be drawn.
 */
export async function renderClipStill(
  asset: MediaAsset,
  sourceTime: number,
  canvas: HTMLCanvasElement,
): Promise<boolean> {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return false;
  if (asset.type === 'procedural') {
    renderProceduralFrame(ctx, asset.proceduralId, sourceTime, canvas.width, canvas.height);
    return true;
  }
  if (!asset.posterUrl) return false;
  try {
    const image = await loadPoster(asset.posterUrl);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const scale = Math.min(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    ctx.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    return true;
  } catch {
    return false;
  }
}
