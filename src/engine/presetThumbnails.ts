/**
 * Renders graded preview thumbnails for the preset grid: one small WebGL2 compositor (same shader
 * as the preview, so thumbnails match exactly) grades a still once per preset and copies the
 * result into each card's canvas. Falls back to the Canvas 2D compositor if WebGL2 is unavailable.
 */
import type { ColorGradeParams } from '../types/studio';
import { Canvas2DCompositor } from './canvasFallback';
import type { Compositor, FrameImage } from './compositing';
import { WebGLCompositor } from './webglCompositor';

export const PRESET_THUMBNAIL_WIDTH = 320;
export const PRESET_THUMBNAIL_HEIGHT = 180;

export class PresetThumbnailRenderer {
  private compositor: Compositor | null = null;

  private ensure(): Compositor {
    if (!this.compositor) {
      const canvas = document.createElement('canvas');
      this.compositor =
        WebGLCompositor.create(canvas, () => this.handleLost(), {
          width: PRESET_THUMBNAIL_WIDTH,
          height: PRESET_THUMBNAIL_HEIGHT,
        }) ?? new Canvas2DCompositor(document.createElement('canvas'));
    }
    return this.compositor;
  }

  private handleLost(): void {
    this.compositor?.dispose();
    this.compositor = new Canvas2DCompositor(document.createElement('canvas'));
  }

  /** Grades `still` with `grade` and draws it, scaled, into `target`. */
  draw(still: FrameImage, grade: ColorGradeParams, target: HTMLCanvasElement): void {
    const compositor = this.ensure();
    compositor.render({ kind: 'single', a: { image: still, grade } }, -1);
    const ctx = target.getContext('2d');
    if (!ctx) return;
    // Copy right after rendering: the WebGL drawing buffer is not preserved past this task.
    ctx.drawImage(compositor.canvas, 0, 0, target.width, target.height);
  }

  dispose(): void {
    this.compositor?.dispose();
    this.compositor = null;
  }
}
