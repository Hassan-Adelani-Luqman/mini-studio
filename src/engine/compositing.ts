/**
 * The contract between the RenderEngine and its compositors (WebGL2 and the Canvas 2D fallback):
 * one call per frame with up to two graded layers and a transition between them.
 */
import type { ColorGradeParams, TransitionType } from '../types/studio';

/** Internal programme resolution. The preview scales this to fit; exports use it as is. */
export const OUTPUT_WIDTH = 1280;
export const OUTPUT_HEIGHT = 720;
export const OUTPUT_ASPECT = OUTPUT_WIDTH / OUTPUT_HEIGHT;

/** A decoded (or generated) frame ready to draw or upload as a texture. */
export interface FrameImage {
  source: HTMLCanvasElement | HTMLVideoElement;
  width: number;
  height: number;
  /** Changes whenever the pixels change, so an unchanged frame is never re-uploaded. */
  version: number;
}

export interface LayerInput {
  /** null when the source has no frame yet (still loading): the layer renders black. */
  image: FrameImage | null;
  grade: ColorGradeParams;
}

export type CompositeFrame =
  | { kind: 'empty' }
  | { kind: 'single'; a: LayerInput }
  | { kind: 'transition'; a: LayerInput; b: LayerInput; type: TransitionType; progress: number };

export type RendererKind = 'webgl2' | 'canvas2d';

export interface Compositor {
  readonly kind: RendererKind;
  readonly canvas: HTMLCanvasElement;
  /** `splitCompare`: -1 when Before/After is off, else the normalised x of the split (raw on the left). */
  render(frame: CompositeFrame, splitCompare: number): void;
  dispose(): void;
}

/** Shader ids for `u_transitionType` (PROJECT_SPEC §5.3). */
export const TRANSITION_SHADER_ID: Readonly<Record<TransitionType, number>> = {
  none: 0,
  'cross-dissolve': 1,
  'dip-to-black': 2,
  'dip-to-white': 3,
  'wipe-left': 4,
  'zoom-blur': 5,
};

/**
 * Size of an image fitted inside the frame without cropping ("contain"), as a fraction of the
 * frame on each axis. A 16:9 source gives [1, 1]; a portrait phone clip gives pillarbox bars.
 */
export function fitContain(
  imageWidth: number,
  imageHeight: number,
  frameAspect = OUTPUT_ASPECT,
): [number, number] {
  if (imageWidth <= 0 || imageHeight <= 0) return [1, 1];
  const imageAspect = imageWidth / imageHeight;
  return imageAspect >= frameAspect ? [1, frameAspect / imageAspect] : [imageAspect / frameAspect, 1];
}
