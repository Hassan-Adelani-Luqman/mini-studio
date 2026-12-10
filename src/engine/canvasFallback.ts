/**
 * Canvas 2D fallback compositor and the overlay element renderer.
 *
 * The fallback runs when WebGL2 is missing, fails, or loses its context. Its grade is a close
 * approximation of the shader (CSS filters for exposure / contrast / saturation, blend-mode washes
 * for white balance, tone, fade and vignette), not a pixel match.
 *
 * Overlays always render with Canvas 2D onto their own canvas above the video, in a 1280×720
 * logical space scaled to the device pixel ratio, so text stays crisp at any preview size.
 */
import type { ColorGradeParams, OverlayElement, OverlayPosition } from '../types/studio';
import { clamp } from '../utils/math';
import {
  OUTPUT_HEIGHT,
  OUTPUT_WIDTH,
  fitContain,
  type CompositeFrame,
  type Compositor,
  type FrameImage,
} from './compositing';

// ─── Fallback compositor ────────────────────────────────────────────────────────────────────────

function create2d(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas 2D is unavailable');
  return { canvas, ctx };
}

function drawFitted(ctx: CanvasRenderingContext2D, image: FrameImage, zoom: number): void {
  const [fitW, fitH] = fitContain(image.width, image.height);
  const width = OUTPUT_WIDTH * fitW * zoom;
  const height = OUTPUT_HEIGHT * fitH * zoom;
  ctx.drawImage(image.source, (OUTPUT_WIDTH - width) / 2, (OUTPUT_HEIGHT - height) / 2, width, height);
}

function wash(ctx: CanvasRenderingContext2D, operation: GlobalCompositeOperation, color: string, alpha: number): void {
  if (alpha <= 0.002) return;
  ctx.globalCompositeOperation = operation;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
}

/** Draws `image` into `ctx` (black first), graded when `grade` is given. */
function drawLayer(
  ctx: CanvasRenderingContext2D,
  image: FrameImage | null,
  grade: ColorGradeParams | null,
  zoom = 1,
): void {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
  if (!image) {
    ctx.restore();
    return;
  }
  if (grade) {
    const brightness = Math.pow(2, grade.exposure * 1.4);
    const contrast = 1 + grade.contrast * 0.85;
    const saturate = Math.max(0, 1 + grade.saturation);
    ctx.filter = `brightness(${brightness.toFixed(3)}) contrast(${contrast.toFixed(3)}) saturate(${saturate.toFixed(3)})`;
  }
  drawFitted(ctx, image, zoom);
  ctx.filter = 'none';

  if (grade) {
    wash(ctx, 'soft-light', grade.temperature >= 0 ? '#ff9a3c' : '#3c8cff', Math.abs(grade.temperature) * 0.55);
    wash(ctx, 'soft-light', grade.tint >= 0 ? '#ff3cc8' : '#3cff78', Math.abs(grade.tint) * 0.4);
    wash(ctx, grade.shadows >= 0 ? 'screen' : 'multiply', grade.shadows >= 0 ? '#ffffff' : '#000000', Math.abs(grade.shadows) * 0.12);
    wash(ctx, grade.highlights >= 0 ? 'screen' : 'multiply', grade.highlights >= 0 ? '#ffffff' : '#d9d9d9', Math.abs(grade.highlights) * 0.35);
    wash(ctx, 'lighten', '#484848', grade.fade * 1.6);
    if (grade.vignette > 0.002) {
      const radius = Math.hypot(OUTPUT_WIDTH, OUTPUT_HEIGHT) / 2;
      const vignette = ctx.createRadialGradient(
        OUTPUT_WIDTH / 2, OUTPUT_HEIGHT / 2, radius * 0.3,
        OUTPUT_WIDTH / 2, OUTPUT_HEIGHT / 2, radius,
      );
      vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vignette.addColorStop(1, `rgba(0, 0, 0, ${grade.vignette * 0.85})`);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
    }
  }
  ctx.restore();
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export class Canvas2DCompositor implements Compositor {
  readonly kind = 'canvas2d' as const;
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly layerA = create2d(OUTPUT_WIDTH, OUTPUT_HEIGHT);
  private readonly layerB = create2d(OUTPUT_WIDTH, OUTPUT_HEIGHT);
  private readonly mask = document.createElement('canvas');

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.width = OUTPUT_WIDTH;
    canvas.height = OUTPUT_HEIGHT;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is unavailable');
    this.ctx = ctx;
    this.mask.width = OUTPUT_WIDTH;
    this.mask.height = OUTPUT_HEIGHT;
  }

  render(frame: CompositeFrame, splitCompare: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
    if (frame.kind !== 'empty') {
      this.composite(frame, true);
      if (splitCompare >= 0) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, OUTPUT_WIDTH * splitCompare, OUTPUT_HEIGHT);
        ctx.clip();
        this.composite(frame, false);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /** Draws the frame onto the output, graded or raw. */
  private composite(frame: Exclude<CompositeFrame, { kind: 'empty' }>, graded: boolean): void {
    const { ctx } = this;
    if (frame.kind === 'single') {
      drawLayer(this.layerA.ctx, frame.a.image, graded ? frame.a.grade : null);
      ctx.drawImage(this.layerA.canvas, 0, 0);
      return;
    }

    const p = clamp(frame.progress, 0, 1);
    const zoomed = frame.type === 'zoom-blur';
    const eased = smoothstep(0, 1, p);
    drawLayer(this.layerA.ctx, frame.a.image, graded ? frame.a.grade : null, zoomed ? 1 + 0.35 * eased : 1);
    drawLayer(this.layerB.ctx, frame.b.image, graded ? frame.b.grade : null, zoomed ? 1.35 - 0.35 * eased : 1);

    switch (frame.type) {
      case 'cross-dissolve':
      case 'zoom-blur': {
        const mix = frame.type === 'zoom-blur' ? smoothstep(0.3, 0.7, p) : eased;
        ctx.globalAlpha = 1;
        ctx.drawImage(this.layerA.canvas, 0, 0);
        ctx.globalAlpha = mix;
        ctx.drawImage(this.layerB.canvas, 0, 0);
        ctx.globalAlpha = 1;
        return;
      }
      case 'dip-to-black':
      case 'dip-to-white': {
        const first = p < 0.5;
        ctx.drawImage(first ? this.layerA.canvas : this.layerB.canvas, 0, 0);
        ctx.globalAlpha = first ? smoothstep(0, 1, p * 2) : 1 - smoothstep(0, 1, p * 2 - 1);
        ctx.fillStyle = frame.type === 'dip-to-black' ? '#000' : '#fff';
        ctx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
        ctx.globalAlpha = 1;
        return;
      }
      case 'wipe-left': {
        // Feathered edge: mask layer B with a horizontal gradient, then draw it over A.
        const feather = 0.03;
        const edge = (1 + feather - (1 + 2 * feather) * p) * OUTPUT_WIDTH;
        const maskCtx = this.mask.getContext('2d');
        if (!maskCtx) return;
        maskCtx.globalCompositeOperation = 'source-over';
        maskCtx.clearRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
        maskCtx.drawImage(this.layerB.canvas, 0, 0);
        const ramp = maskCtx.createLinearGradient(edge - feather * 0.5 * OUTPUT_WIDTH, 0, edge + feather * 0.5 * OUTPUT_WIDTH, 0);
        ramp.addColorStop(0, 'rgba(0, 0, 0, 0)');
        ramp.addColorStop(1, 'rgba(0, 0, 0, 1)');
        maskCtx.globalCompositeOperation = 'destination-in';
        maskCtx.fillStyle = ramp;
        maskCtx.fillRect(0, 0, OUTPUT_WIDTH, OUTPUT_HEIGHT);
        ctx.drawImage(this.layerA.canvas, 0, 0);
        ctx.drawImage(this.mask, 0, 0);
        return;
      }
      case 'none':
        ctx.drawImage(p < 0.5 ? this.layerA.canvas : this.layerB.canvas, 0, 0);
        return;
    }
  }

  dispose(): void {
    this.layerA.canvas.width = 0;
    this.layerB.canvas.width = 0;
    this.mask.width = 0;
  }
}

// ─── Overlay elements ───────────────────────────────────────────────────────────────────────────

export const OVERLAY_FONT = '"Inter Variable", Inter, system-ui, -apple-system, sans-serif';

export function easeOutCubic(x: number): number {
  const t = clamp(x, 0, 1);
  return 1 - Math.pow(1 - t, 3);
}

export interface OverlayAppearance {
  visible: boolean;
  /** Eased entry progress, 0 → 1. */
  enter: number;
  /** Eased exit progress, 1 → 0 as the element leaves. */
  exit: number;
  opacity: number;
  /** Seconds since the element started. */
  elapsed: number;
  /** Linear progress through the whole element, 0 → 1. */
  progress: number;
}

const HIDDEN: OverlayAppearance = { visible: false, enter: 0, exit: 0, opacity: 0, elapsed: 0, progress: 0 };

/**
 * Entry / exit animation state of an overlay at `time`. If the fades are longer than the element,
 * they are scaled down proportionally so the element still reaches full opacity.
 */
export function overlayAppearance(overlay: OverlayElement, time: number): OverlayAppearance {
  const elapsed = time - overlay.startTime;
  const remaining = overlay.startTime + overlay.duration - time;
  if (elapsed < 0 || remaining <= 0 || overlay.duration <= 0) return HIDDEN;
  const totalFade = overlay.fadeIn + overlay.fadeOut;
  const scale = totalFade > overlay.duration ? overlay.duration / totalFade : 1;
  const fadeIn = overlay.fadeIn * scale;
  const fadeOut = overlay.fadeOut * scale;
  const enter = fadeIn > 0 ? easeOutCubic(elapsed / fadeIn) : 1;
  const exit = fadeOut > 0 ? easeOutCubic(remaining / fadeOut) : 1;
  return {
    visible: true,
    enter,
    exit,
    opacity: Math.min(enter, exit),
    elapsed,
    progress: clamp(elapsed / overlay.duration, 0, 1),
  };
}

type HorizontalAlign = 'left' | 'center' | 'right';
type VerticalAlign = 'top' | 'middle' | 'bottom';

const SAFE_X = 72;
const SAFE_Y = 56;

export const OVERLAY_ANCHORS: Readonly<
  Record<OverlayPosition, { x: number; y: number; h: HorizontalAlign; v: VerticalAlign }>
> = {
  'top-left': { x: SAFE_X, y: SAFE_Y, h: 'left', v: 'top' },
  'top-right': { x: OUTPUT_WIDTH - SAFE_X, y: SAFE_Y, h: 'right', v: 'top' },
  center: { x: OUTPUT_WIDTH / 2, y: OUTPUT_HEIGHT / 2, h: 'center', v: 'middle' },
  'bottom-left': { x: SAFE_X, y: OUTPUT_HEIGHT - SAFE_Y, h: 'left', v: 'bottom' },
  'bottom-center': { x: OUTPUT_WIDTH / 2, y: OUTPUT_HEIGHT - SAFE_Y, h: 'center', v: 'bottom' },
};

function setFont(ctx: CanvasRenderingContext2D, weight: number, size: number, tracking = 0): void {
  ctx.font = `${weight} ${size}px ${OVERLAY_FONT}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${tracking}px`;
}

/** Top-left corner of a box of the given size placed at the overlay's anchor. */
function placeBox(position: OverlayPosition, width: number, height: number): { x: number; y: number } {
  const anchor = OVERLAY_ANCHORS[position];
  const x = anchor.h === 'left' ? 0 : anchor.h === 'right' ? -width : -width / 2;
  const y = anchor.v === 'top' ? 0 : anchor.v === 'bottom' ? -height : -height / 2;
  return { x, y };
}

function drawLowerThird(ctx: CanvasRenderingContext2D, overlay: OverlayElement, look: OverlayAppearance): void {
  const padX = 22;
  const barWidth = 6;
  setFont(ctx, 600, 34, -0.4);
  const titleWidth = ctx.measureText(overlay.title).width;
  const subtitle = overlay.subtitle?.trim() ?? '';
  setFont(ctx, 450, 20, 0);
  const subtitleWidth = subtitle ? ctx.measureText(subtitle).width : 0;
  const width = barWidth + padX * 2 + Math.max(titleWidth, subtitleWidth);
  const height = subtitle ? 100 : 70;
  const { x, y } = placeBox(overlay.position, width, height);

  const reveal = look.enter;
  const slide = (1 - look.enter) * -26 + (1 - look.exit) * -14;
  ctx.globalAlpha = look.opacity;
  ctx.translate(slide, 0);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, barWidth + (width - barWidth) * reveal, height);
  ctx.clip();
  ctx.fillStyle = 'rgba(10, 10, 14, 0.74)';
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 6);
  ctx.fill();
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  setFont(ctx, 600, 34, -0.4);
  ctx.fillText(overlay.title, x + barWidth + padX, y + (subtitle ? 37 : height / 2));
  if (subtitle) {
    setFont(ctx, 450, 20, 0);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillText(subtitle, x + barWidth + padX, y + 72);
  }
  ctx.restore();

  ctx.fillStyle = overlay.accentColor;
  ctx.beginPath();
  ctx.roundRect(x, y, barWidth, height, [6, 0, 0, 6]);
  ctx.fill();
}

function drawTitleCard(ctx: CanvasRenderingContext2D, overlay: OverlayElement, look: OverlayAppearance): void {
  const subtitle = overlay.subtitle?.trim() ?? '';
  setFont(ctx, 700, 72, -1.6);
  const titleWidth = ctx.measureText(overlay.title).width;
  const height = subtitle ? 150 : 96;
  const width = Math.max(titleWidth, 200);
  const { x, y } = placeBox(overlay.position, width, height);
  const centerX = x + width / 2;
  const centerY = y + height / 2;

  // Soft scrim for legibility over bright footage.
  const scrim = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, width * 0.75);
  scrim.addColorStop(0, `rgba(0, 0, 0, ${0.42 * look.opacity})`);
  scrim.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = scrim;
  ctx.fillRect(centerX - width, centerY - width * 0.6, width * 2, width * 1.2);

  const scale = 0.94 + 0.06 * look.enter;
  ctx.translate(centerX, centerY);
  ctx.scale(scale, scale);
  ctx.translate(-centerX, -centerY);
  ctx.globalAlpha = look.opacity;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 24;
  ctx.fillStyle = '#ffffff';
  setFont(ctx, 700, 72, -1.6);
  ctx.fillText(overlay.title, centerX, y + 40);
  ctx.shadowBlur = 0;
  ctx.fillStyle = overlay.accentColor;
  ctx.fillRect(centerX - 28 * look.enter, y + 86, 56 * look.enter, 4);
  if (subtitle) {
    setFont(ctx, 400, 26, 0);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.fillText(subtitle, centerX, y + 124);
  }
}

function drawCalloutBadge(ctx: CanvasRenderingContext2D, overlay: OverlayElement, look: OverlayAppearance): void {
  const text = overlay.title.toUpperCase();
  setFont(ctx, 600, 17, 1.6);
  const textWidth = ctx.measureText(text).width;
  const height = 44;
  const dot = 10;
  const width = 18 + dot + 12 + textWidth + 20;
  const { x, y } = placeBox(overlay.position, width, height);

  const scale = 0.88 + 0.12 * look.enter;
  const lift = (1 - look.enter) * -10;
  ctx.translate(x + width / 2, y + height / 2 + lift);
  ctx.scale(scale, scale);
  ctx.translate(-(x + width / 2), -(y + height / 2));
  ctx.globalAlpha = look.opacity;

  ctx.fillStyle = 'rgba(12, 12, 16, 0.8)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, height / 2);
  ctx.fill();
  ctx.stroke();

  const pulse = 0.6 + 0.4 * Math.sin(look.elapsed * 4);
  ctx.save();
  ctx.shadowColor = overlay.accentColor;
  ctx.shadowBlur = 14 * pulse;
  ctx.fillStyle = overlay.accentColor;
  ctx.beginPath();
  ctx.arc(x + 18 + dot / 2, y + height / 2, dot / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  setFont(ctx, 600, 17, 1.6);
  ctx.fillText(text, x + 18 + dot + 12, y + height / 2 + 1);
}

function drawCaptionBar(ctx: CanvasRenderingContext2D, overlay: OverlayElement, look: OverlayAppearance): void {
  const words = overlay.title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return;
  let size = 28;
  setFont(ctx, 500, size, 0);
  const spaceWidth = ctx.measureText(' ').width;
  let textWidth = ctx.measureText(words.join(' ')).width;
  if (textWidth > 1040) {
    size = Math.max(16, Math.floor((size * 1040) / textWidth));
    setFont(ctx, 500, size, 0);
    textWidth = ctx.measureText(words.join(' ')).width;
  }
  const height = size + 30;
  const width = textWidth + 48;
  const { x, y } = placeBox(overlay.position, width, height);

  ctx.translate(0, (1 - look.enter) * 12);
  ctx.globalAlpha = look.opacity;
  ctx.fillStyle = 'rgba(8, 8, 10, 0.76)';
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 14);
  ctx.fill();

  // Karaoke: words light up in time, the current word in the accent colour.
  const spoken = look.progress * words.length * 1.1;
  ctx.textBaseline = 'middle';
  let cursor = x + 24;
  const space = ctx.measureText(' ').width || spaceWidth;
  words.forEach((word, index) => {
    ctx.fillStyle =
      index < Math.floor(spoken)
        ? '#ffffff'
        : index === Math.floor(spoken)
          ? overlay.accentColor
          : 'rgba(255, 255, 255, 0.5)';
    ctx.fillText(word, cursor, y + height / 2 + 1);
    cursor += ctx.measureText(word).width + space;
  });
}

/**
 * A key that changes only when the drawn overlay layer would look different: which overlays are
 * visible, their fade state, the karaoke word, and the badge pulse. Lets the engine skip
 * redrawing (and re-presenting) an unchanged overlay canvas, e.g. a lower third at full opacity.
 */
export function overlayFrameKey(overlays: readonly OverlayElement[], time: number): string {
  let key = '';
  for (const overlay of overlays) {
    const look = overlayAppearance(overlay, time);
    if (!look.visible || look.opacity <= 0.001) continue;
    key += `${overlay.id}:${Math.round(look.enter * 500)}:${Math.round(look.exit * 500)}`;
    if (overlay.template === 'callout-badge') key += `:${Math.round(look.elapsed * 60)}`;
    if (overlay.template === 'caption-bar') {
      const words = overlay.title.trim().split(/\s+/).length;
      key += `:${Math.floor(look.progress * words * 1.1)}`;
    }
    key += '|';
  }
  return key;
}

/**
 * Draws every overlay visible at `time`, in array order (later elements on top). `ctx` must be
 * transformed so that one unit equals one pixel of the 1280×720 programme.
 */
export function drawOverlays(
  ctx: CanvasRenderingContext2D,
  overlays: readonly OverlayElement[],
  time: number,
): number {
  let drawn = 0;
  for (const overlay of overlays) {
    const look = overlayAppearance(overlay, time);
    if (!look.visible || look.opacity <= 0.001) continue;
    const anchor = OVERLAY_ANCHORS[overlay.position];
    ctx.save();
    ctx.translate(anchor.x, anchor.y);
    ctx.scale(overlay.scale, overlay.scale);
    ctx.textAlign = 'left';
    switch (overlay.template) {
      case 'lower-third':
        drawLowerThird(ctx, overlay, look);
        break;
      case 'title-card':
        drawTitleCard(ctx, overlay, look);
        break;
      case 'callout-badge':
        drawCalloutBadge(ctx, overlay, look);
        break;
      case 'caption-bar':
        drawCaptionBar(ctx, overlay, look);
        break;
    }
    ctx.restore();
    drawn += 1;
  }
  return drawn;
}
