/**
 * Procedural demo footage (PROJECT_SPEC FR-1.1).
 *
 * Four deterministic animated scenes drawn with Canvas 2D: the same time always gives the same
 * frame, so they behave exactly like decoded video (seekable, reversible, frame-steppable) while
 * costing nothing to download and never tainting a WebGL texture.
 *
 * Performance rules (two scenes render at once during a transition, on modest GPUs too):
 * static backgrounds are drawn once per size and reused; repeated soft shapes (bokeh, particles)
 * are pre-rendered sprites; thin repeated shapes (rain, bars) are batched into a single path.
 * All sizes derive from the canvas height, so scenes look the same at any render resolution.
 */
import type { ProceduralSceneId } from '../types/studio';

export type SceneRenderer = (
  ctx: CanvasRenderingContext2D,
  timeInClipSec: number,
  width: number,
  height: number,
) => void;

export interface ProceduralScene {
  id: ProceduralSceneId;
  renderFrame: SceneRenderer;
}

// ─── Shared helpers ─────────────────────────────────────────────────────────────────────────────

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrap(value: number, size: number): number {
  return ((value % size) + size) % size;
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable');
  return ctx;
}

const layerCache = new Map<string, HTMLCanvasElement>();

/** A static layer drawn once per key (include the size in the key) and reused every frame. */
function cachedLayer(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
): HTMLCanvasElement {
  let layer = layerCache.get(key);
  if (!layer) {
    layer = createCanvas(width, height);
    draw(context2d(layer), layer.width, layer.height);
    layerCache.set(key, layer);
  }
  return layer;
}

/** A soft round sprite (radial falloff), drawn scaled for glows, bokeh and particles. */
function glowSprite(color: string, rim = false): HTMLCanvasElement {
  return cachedLayer(`sprite:${color}:${rim}`, 128, 128, (ctx) => {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    if (rim) {
      // Bokeh disc: faint centre, brighter defined rim.
      gradient.addColorStop(0, withAlpha(color, 0.35));
      gradient.addColorStop(0.78, withAlpha(color, 0.55));
      gradient.addColorStop(0.92, withAlpha(color, 0.85));
      gradient.addColorStop(1, withAlpha(color, 0));
    } else {
      gradient.addColorStop(0, withAlpha(color, 1));
      gradient.addColorStop(0.35, withAlpha(color, 0.45));
      gradient.addColorStop(1, withAlpha(color, 0));
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  });
}

/** `#rrggbb` + alpha → `rgba(...)`. */
function withAlpha(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

function drawSprite(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  x: number,
  y: number,
  radius: number,
  alpha: number,
): void {
  if (alpha <= 0.002 || radius <= 0) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
}

// ─── 1. Golden Coast ────────────────────────────────────────────────────────────────────────────

const coastRandom = mulberry32(1101);
const COAST_CLOUDS = Array.from({ length: 16 }, (_, index) => ({
  layer: index % 3,
  x: coastRandom(),
  y: 0.12 + coastRandom() * 0.6,
  length: 0.12 + coastRandom() * 0.22,
  thickness: 0.008 + coastRandom() * 0.014,
  alpha: 0.35 + coastRandom() * 0.35,
}));
const COAST_GLINTS = Array.from({ length: 46 }, () => ({
  x: coastRandom(),
  depth: coastRandom(),
  phase: coastRandom() * Math.PI * 2,
  speed: 1.5 + coastRandom() * 2.5,
}));
const COAST_WAVES = Array.from({ length: 34 }, () => ({
  x: coastRandom(),
  depth: coastRandom(),
  length: 0.04 + coastRandom() * 0.12,
  phase: coastRandom() * Math.PI * 2,
}));
const COAST_HORIZON = 0.6;

function drawCoastBase(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const horizon = h * COAST_HORIZON;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#171338');
  sky.addColorStop(0.3, '#3d2263');
  sky.addColorStop(0.58, '#a23f6e');
  sky.addColorStop(0.8, '#e8705a');
  sky.addColorStop(0.94, '#fbb26a');
  sky.addColorStop(1, '#ffd889');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizon);

  const sea = ctx.createLinearGradient(0, horizon, 0, h);
  sea.addColorStop(0, '#d7785e');
  sea.addColorStop(0.08, '#8c4a63');
  sea.addColorStop(0.35, '#432c58');
  sea.addColorStop(1, '#120f26');
  ctx.fillStyle = sea;
  ctx.fillRect(0, horizon, w, h - horizon);

  const haze = ctx.createLinearGradient(0, horizon - h * 0.05, 0, horizon + h * 0.03);
  haze.addColorStop(0, 'rgba(255, 214, 160, 0)');
  haze.addColorStop(0.65, 'rgba(255, 214, 160, 0.35)');
  haze.addColorStop(1, 'rgba(255, 214, 160, 0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, horizon - h * 0.05, w, h * 0.08);
}

function drawHeadland(
  ctx: CanvasRenderingContext2D,
  points: readonly (readonly [number, number])[],
  offsetX: number,
  w: number,
  h: number,
  horizon: number,
  fill: string,
  rim: string,
): void {
  ctx.beginPath();
  ctx.moveTo(offsetX + (points[0]?.[0] ?? 0) * w, horizon);
  for (const [x, y] of points) ctx.lineTo(offsetX + x * w, horizon - y * h);
  ctx.lineTo(offsetX + (points[points.length - 1]?.[0] ?? 1) * w, horizon);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = rim;
  ctx.lineWidth = Math.max(1, h * 0.002);
  ctx.stroke();
}

const renderGoldenCoast: SceneRenderer = (ctx, t, w, h) => {
  const horizon = h * COAST_HORIZON;
  const s = h / 720;
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(cachedLayer(`coast:${w}x${h}`, w, h, drawCoastBase), 0, 0);

  // The camera pans slowly right, so the sun drifts left and sinks a little.
  const sunX = w * 0.63 - t * w * 0.0045;
  const sunY = horizon - h * 0.075 + t * h * 0.0018;

  ctx.globalCompositeOperation = 'lighter';
  drawSprite(ctx, glowSprite('#ff9a5a'), sunX, sunY, h * 0.95, 0.38);
  drawSprite(ctx, glowSprite('#ffd38a'), sunX, sunY, h * 0.36, 0.55);
  ctx.globalCompositeOperation = 'source-over';

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, horizon);
  ctx.clip();
  const disc = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, h * 0.07);
  disc.addColorStop(0, '#fffaf0');
  disc.addColorStop(0.7, '#ffe3a6');
  disc.addColorStop(1, 'rgba(255, 210, 140, 0)');
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(sunX, sunY, h * 0.07, 0, Math.PI * 2);
  ctx.fill();

  // Long sunset cloud streaks, three parallax layers, with sunlit undersides.
  for (const cloud of COAST_CLOUDS) {
    const speed = [0.004, 0.008, 0.013][cloud.layer] ?? 0.008;
    const length = cloud.length * w;
    const x = wrap(cloud.x * (w + length * 2) - t * speed * w, w + length * 2) - length;
    const y = cloud.y * horizon;
    const warmth = cloud.y;
    const body = warmth > 0.5 ? '#f6a07a' : '#c27aa8';
    const underside = warmth > 0.5 ? '#ffd9a0' : '#f0a6b8';
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(length, cloud.thickness * h);
    ctx.globalAlpha = cloud.alpha * 0.8;
    ctx.drawImage(glowSprite(body), -1, -1, 2, 2);
    ctx.globalAlpha = cloud.alpha * 0.55;
    ctx.drawImage(glowSprite(underside), -0.75, -0.25, 1.5, 1.1);
    ctx.restore();
  }
  ctx.restore();
  ctx.globalAlpha = 1;

  drawHeadland(
    ctx,
    [[-0.02, 0], [0.06, 0.035], [0.12, 0.05], [0.18, 0.042], [0.24, 0.02], [0.3, 0]],
    w * 0.62 - t * w * 0.0025,
    w,
    h,
    horizon,
    'rgba(86, 40, 74, 0.88)',
    'rgba(255, 190, 150, 0.22)',
  );
  drawHeadland(
    ctx,
    [[-0.1, 0], [-0.04, 0.06], [0.04, 0.11], [0.1, 0.095], [0.17, 0.06], [0.24, 0.03], [0.32, 0]],
    -t * w * 0.006,
    w,
    h,
    horizon,
    '#26142d',
    'rgba(255, 150, 120, 0.32)',
  );

  // Sun reflection: shimmering rows that widen toward the viewer.
  ctx.globalCompositeOperation = 'lighter';
  const rows = 64;
  for (let index = 0; index < rows; index += 1) {
    const f = index / rows;
    const y = horizon + Math.pow(f, 1.7) * (h - horizon);
    const rowHeight = (1.4 + f * 8) * s;
    const spread = w * (0.018 + f * 0.1);
    const wobble = Math.sin(t * 1.9 + index * 1.37) * 0.5 + 0.5;
    const segment = spread * (0.3 + 0.7 * wobble);
    const x = sunX + Math.sin(t * 0.9 + index * 2.11) * spread * 0.35;
    const alpha = Math.pow(1 - f, 1.3) * (0.2 + 0.55 * wobble);
    ctx.fillStyle = `rgba(255, 210, 150, ${alpha})`;
    ctx.beginPath();
    ctx.ellipse(x, y, segment / 2, rowHeight / 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Twinkling glints scattered around the reflection.
  for (const glint of COAST_GLINTS) {
    const flash = Math.pow(Math.max(0, Math.sin(t * glint.speed + glint.phase)), 10);
    if (flash < 0.02) continue;
    const y = horizon + Math.pow(glint.depth, 1.5) * (h - horizon);
    const x = sunX + (glint.x - 0.5) * w * (0.15 + glint.depth * 0.5);
    drawSprite(ctx, glowSprite('#ffe6b8'), x, y, (3 + glint.depth * 7) * s, flash * 0.9);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // Darker wave lines for texture.
  ctx.strokeStyle = 'rgba(24, 12, 40, 0.28)';
  ctx.lineWidth = Math.max(1, 1.2 * s);
  ctx.beginPath();
  for (const wave of COAST_WAVES) {
    const y = horizon + Math.pow(wave.depth, 1.6) * (h - horizon) + 2 * s;
    const length = wave.length * w * (0.4 + wave.depth);
    const x = wrap(wave.x * w + Math.sin(t * 0.6 + wave.phase) * 12 * s - t * 4 * s, w + length) - length;
    ctx.moveTo(x, y);
    ctx.lineTo(x + length, y);
  }
  ctx.stroke();

  // A few distant birds gliding across.
  ctx.strokeStyle = 'rgba(40, 18, 44, 0.75)';
  ctx.lineWidth = Math.max(1, 1.6 * s);
  ctx.lineCap = 'round';
  for (let bird = 0; bird < 3; bird += 1) {
    const x = wrap(w * (0.15 + bird * 0.27) + t * w * (0.012 + bird * 0.003), w * 1.2) - w * 0.1;
    const y = h * (0.26 + bird * 0.05) + Math.sin(t * 0.5 + bird * 2) * h * 0.015;
    const flap = Math.sin(t * 5.5 + bird * 1.3) * 5 * s;
    const span = (9 - bird * 1.5) * s;
    ctx.beginPath();
    ctx.moveTo(x - span, y - flap);
    ctx.quadraticCurveTo(x - span * 0.4, y - flap * 0.2 - 2 * s, x, y);
    ctx.quadraticCurveTo(x + span * 0.4, y - flap * 0.2 - 2 * s, x + span, y - flap);
    ctx.stroke();
  }
};

// ─── 2. Neon City ───────────────────────────────────────────────────────────────────────────────

const NEON_HORIZON = 0.6;
const neonRandom = mulberry32(2202);
const NEON_PALETTE = ['#22d3ee', '#e879f9', '#a78bfa', '#f472b6', '#fbbf24'] as const;
const NEON_ORBS = Array.from({ length: 34 }, () => ({
  x: neonRandom(),
  y: neonRandom() * 0.85,
  depth: neonRandom(),
  color: NEON_PALETTE[Math.floor(neonRandom() * (neonRandom() < 0.15 ? 5 : 4))] ?? '#22d3ee',
  phase: neonRandom() * Math.PI * 2,
}));
const NEON_RAIN = Array.from({ length: 170 }, () => ({
  x: neonRandom(),
  y: neonRandom(),
  length: 0.03 + neonRandom() * 0.05,
  speed: 0.9 + neonRandom() * 0.8,
  near: neonRandom() < 0.35,
}));

function drawNeonSky(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const horizon = h * NEON_HORIZON;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#060418');
  sky.addColorStop(0.45, '#1a0b3a');
  sky.addColorStop(0.75, '#4a1260');
  sky.addColorStop(1, '#a12d78');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizon);

  const ground = ctx.createLinearGradient(0, horizon, 0, h);
  ground.addColorStop(0, '#2a0b3d');
  ground.addColorStop(0.25, '#12082a');
  ground.addColorStop(1, '#05040f');
  ctx.fillStyle = ground;
  ctx.fillRect(0, horizon, w, h - horizon);
}

/** A tileable skyline strip, `2w` wide so it can scroll seamlessly. */
function drawSkyline(near: boolean): (ctx: CanvasRenderingContext2D, w: number, h: number) => void {
  return (ctx, w, h) => {
    const random = mulberry32(near ? 31 : 17);
    const base = h;
    const scale = h / (near ? 0.38 : 0.3) / 720;
    let x = 0;
    while (x < w) {
      const width = w * (near ? 0.035 + random() * 0.05 : 0.025 + random() * 0.035);
      const height = h * (near ? 0.35 + random() * 0.6 : 0.3 + random() * 0.55);
      const top = base - height;

      const facade = ctx.createLinearGradient(0, top, 0, base);
      facade.addColorStop(0, near ? '#1c1236' : '#2a1a4d');
      facade.addColorStop(1, near ? '#06040d' : '#140c2a');
      ctx.fillStyle = facade;
      ctx.fillRect(x, top, width - 1, height);
      if (near) {
        // Rim light from the street signs on one edge.
        ctx.fillStyle = random() < 0.5 ? 'rgba(244, 114, 182, 0.32)' : 'rgba(34, 211, 238, 0.26)';
        ctx.fillRect(random() < 0.5 ? x : x + width - 3, top, 2, height);
        if (random() < 0.3) ctx.fillRect(x + width * 0.45, top - h * 0.08, Math.max(1, width * 0.05), h * 0.08);
      }

      const cell = Math.max(3, 9 * scale);
      for (let wy = top + cell; wy < base - cell; wy += cell * 1.5) {
        if (random() < 0.3) continue; // a whole dark floor
        for (let wx = x + cell * 0.7; wx < x + width - cell; wx += cell * 1.25) {
          if (random() > (near ? 0.42 : 0.3)) continue;
          const pick = random();
          const color = pick < 0.4 ? '#67e8f9' : pick < 0.7 ? '#f0abfc' : pick < 0.88 ? '#fcd34d' : '#e0e7ff';
          ctx.fillStyle = withAlpha(color, near ? 0.45 + random() * 0.45 : 0.22 + random() * 0.25);
          ctx.fillRect(wx, wy, cell * 0.5, cell * 0.65);
        }
      }

      if (near && random() < 0.3) {
        const sign = random() < 0.5 ? '#f472b6' : '#22d3ee';
        const tube = Math.max(2, 3 * scale);
        const signHeight = height * (0.18 + random() * 0.22);
        const signX = x + width * (0.2 + random() * 0.5);
        const signY = top + height * 0.12;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.55;
        ctx.drawImage(glowSprite(sign), signX - 22 * scale, signY - 14 * scale, 44 * scale + tube, signHeight + 28 * scale);
        ctx.globalAlpha = 1;
        ctx.fillStyle = sign;
        ctx.fillRect(signX, signY, tube, signHeight);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.fillRect(signX + tube * 0.3, signY, Math.max(1, tube * 0.4), signHeight);
        ctx.globalCompositeOperation = 'source-over';
      }
      x += width;
    }
  };
}

const renderNeonCity: SceneRenderer = (ctx, t, w, h) => {
  const horizon = h * NEON_HORIZON;
  const s = h / 720;
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(cachedLayer(`neon-sky:${w}x${h}`, w, h, drawNeonSky), 0, 0);

  // Horizon glow, pulsing gently.
  const pulse = 0.75 + 0.25 * Math.sin(t * 0.9);
  ctx.globalCompositeOperation = 'lighter';
  ctx.save();
  ctx.translate(w / 2, horizon - h * 0.04);
  ctx.scale(w * 0.85, h * 0.36);
  ctx.globalAlpha = 0.6 * pulse;
  ctx.drawImage(glowSprite('#ec4899'), -1, -1, 2, 2);
  ctx.restore();
  drawSprite(ctx, glowSprite('#22d3ee'), w * 0.12, horizon - h * 0.08, h * 0.45, 0.22 * (1.2 - pulse * 0.4));
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // Two skyline layers with parallax.
  const farHeight = h * 0.3;
  const nearHeight = h * 0.38;
  const far = cachedLayer(`neon-far:${w}x${h}`, w * 2, farHeight, drawSkyline(false));
  const near = cachedLayer(`neon-near:${w}x${h}`, w * 2, nearHeight, drawSkyline(true));
  ctx.globalAlpha = 1;
  for (const [layer, height, speed] of [
    [far, farHeight, 0.008],
    [near, nearHeight, 0.02],
  ] as const) {
    const offset = wrap(t * speed * w, layer.width);
    ctx.drawImage(layer, -offset, horizon - height);
    ctx.drawImage(layer, layer.width - offset, horizon - height);
  }

  // Wet-street reflection of the skyline glow.
  ctx.save();
  ctx.globalAlpha = 0.32;
  ctx.translate(0, horizon * 2);
  ctx.scale(1, -1);
  const nearOffset = wrap(t * 0.02 * w, near.width);
  ctx.drawImage(near, -nearOffset, horizon - nearHeight);
  ctx.drawImage(near, near.width - nearOffset, horizon - nearHeight);
  ctx.restore();

  // Perspective grid rolling toward the camera.
  ctx.globalCompositeOperation = 'lighter';
  const vanishX = w / 2;
  const phase = wrap(t * 0.9, 1);
  ctx.save();
  ctx.translate(w / 2, horizon);
  ctx.scale(w * 0.6, h * 0.02);
  ctx.globalAlpha = 0.8;
  ctx.drawImage(glowSprite('#f472b6'), -1, -1, 2, 2);
  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.lineWidth = Math.max(1, 1.6 * s);
  for (let line = 0; line < 22; line += 1) {
    const distance = line + 1 - phase;
    const y = horizon + (h - horizon) / distance;
    if (y > h) continue;
    ctx.strokeStyle = `rgba(236, 72, 153, ${Math.min(0.75, 0.9 / distance)})`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.3)';
  ctx.beginPath();
  for (let column = -14; column <= 14; column += 1) {
    ctx.moveTo(vanishX + column * w * 0.01, horizon);
    ctx.lineTo(vanishX + column * w * 0.13, h);
  }
  ctx.stroke();

  // Haze over the far grid so it melts into the horizon.
  ctx.globalCompositeOperation = 'source-over';
  const haze = ctx.createLinearGradient(0, horizon, 0, horizon + h * 0.12);
  haze.addColorStop(0, 'rgba(70, 16, 86, 0.85)');
  haze.addColorStop(1, 'rgba(70, 16, 86, 0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, horizon, w, h * 0.12);

  // Bokeh orbs at several depths, drifting and pulsing.
  ctx.globalCompositeOperation = 'lighter';
  for (const orb of NEON_ORBS) {
    const radius = (10 + orb.depth * 52) * s;
    const x = wrap(orb.x * (w + radius * 2) + t * w * 0.006 * (0.4 + orb.depth), w + radius * 2) - radius;
    const y = orb.y * h + Math.sin(t * 0.5 + orb.phase) * 10 * s;
    const alpha = (0.16 + 0.3 * (1 - orb.depth)) * (0.7 + 0.3 * Math.sin(t * 1.6 + orb.phase));
    drawSprite(ctx, glowSprite(orb.color, true), x, y, radius, alpha);
  }
  ctx.globalAlpha = 1;

  // Rain, batched into two strokes (near and far).
  for (const nearDrops of [false, true]) {
    ctx.strokeStyle = nearDrops ? 'rgba(200, 215, 255, 0.32)' : 'rgba(170, 180, 255, 0.16)';
    ctx.lineWidth = Math.max(1, (nearDrops ? 1.6 : 1) * s);
    ctx.beginPath();
    for (const drop of NEON_RAIN) {
      if (drop.near !== nearDrops) continue;
      const length = drop.length * h * (nearDrops ? 1.6 : 1);
      const y = wrap(drop.y * (h + length) + t * h * drop.speed * (nearDrops ? 1.4 : 1), h + length) - length;
      const x = wrap(drop.x * w - y * 0.12, w);
      ctx.moveTo(x, y);
      ctx.lineTo(x - length * 0.12, y + length);
    }
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
};

// ─── 3. Studio Voice ────────────────────────────────────────────────────────────────────────────

const studioRandom = mulberry32(3303);
const STUDIO_PARTICLES = Array.from({ length: 70 }, () => ({
  x: studioRandom(),
  y: studioRandom(),
  depth: studioRandom(),
  phase: studioRandom() * Math.PI * 2,
}));
const STUDIO_HARMONICS = [
  { m: 3, amp: 0.5, speed: 1.3 },
  { m: 5, amp: 0.32, speed: -1.9 },
  { m: 7, amp: 0.22, speed: 2.6 },
  { m: 11, amp: 0.12, speed: -3.4 },
] as const;

function drawStudioBase(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const room = ctx.createRadialGradient(w * 0.5, h * 0.46, 0, w * 0.5, h * 0.46, w * 0.7);
  room.addColorStop(0, '#1f1b3d');
  room.addColorStop(0.5, '#110f24');
  room.addColorStop(1, '#06060c');
  ctx.fillStyle = room;
  ctx.fillRect(0, 0, w, h);

  // Warm key light from upper left, cool rim from the right.
  const key = ctx.createRadialGradient(w * 0.12, -h * 0.15, 0, w * 0.12, -h * 0.15, w * 0.85);
  key.addColorStop(0, 'rgba(255, 196, 150, 0.22)');
  key.addColorStop(1, 'rgba(255, 196, 150, 0)');
  ctx.fillStyle = key;
  ctx.fillRect(0, 0, w, h);
  const rim = ctx.createRadialGradient(w * 1.05, h * 0.55, 0, w * 1.05, h * 0.55, w * 0.55);
  rim.addColorStop(0, 'rgba(96, 120, 255, 0.16)');
  rim.addColorStop(1, 'rgba(96, 120, 255, 0)');
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, w, h);

  // Soft floor plane.
  const floor = ctx.createLinearGradient(0, h * 0.7, 0, h);
  floor.addColorStop(0, 'rgba(129, 140, 248, 0)');
  floor.addColorStop(0.3, 'rgba(129, 140, 248, 0.06)');
  floor.addColorStop(1, 'rgba(0, 0, 0, 0.4)');
  ctx.fillStyle = floor;
  ctx.fillRect(0, h * 0.7, w, h * 0.3);
}

/** Syllable-like loudness envelope so the rings breathe like speech. */
function speechEnvelope(t: number): number {
  const syllables = Math.abs(Math.sin(t * 4.2)) * (0.55 + 0.45 * Math.sin(t * 1.3));
  const phrase = 0.55 + 0.45 * Math.sin(t * 0.55);
  return 0.25 + 0.75 * syllables * phrase;
}

const renderStudioVoice: SceneRenderer = (ctx, t, w, h) => {
  const s = h / 720;
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(cachedLayer(`studio:${w}x${h}`, w, h, drawStudioBase), 0, 0);

  const cx = w * 0.5;
  const cy = h * 0.47;
  const envelope = speechEnvelope(t);
  const baseRadius = h * 0.13;

  ctx.globalCompositeOperation = 'lighter';
  drawSprite(ctx, glowSprite('#6366f1'), cx, cy, baseRadius * (2.6 + envelope * 0.8), 0.5);
  drawSprite(ctx, glowSprite('#c7d2fe'), cx, cy, baseRadius * (0.85 + envelope * 0.2), 0.55);

  // Concentric waveform rings.
  const ringGradient = ctx.createLinearGradient(cx - baseRadius * 3, cy, cx + baseRadius * 3, cy);
  ringGradient.addColorStop(0, '#818cf8');
  ringGradient.addColorStop(0.5, '#67e8f9');
  ringGradient.addColorStop(1, '#f0abfc');
  ctx.strokeStyle = ringGradient;
  const points = 150;
  for (let ring = 0; ring < 6; ring += 1) {
    const radius = baseRadius + ring * h * 0.048;
    const amplitude = h * (0.018 + ring * 0.004) * envelope;
    ctx.beginPath();
    for (let point = 0; point <= points; point += 1) {
      const angle = (point / points) * Math.PI * 2;
      let offset = 0;
      for (const harmonic of STUDIO_HARMONICS) {
        offset += harmonic.amp * Math.sin(harmonic.m * angle + t * harmonic.speed + ring * 0.7);
      }
      const r = radius + offset * amplitude;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (point === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    const alpha = 0.85 - ring * 0.13;
    ctx.globalAlpha = alpha * 0.18;
    ctx.lineWidth = 7 * s;
    ctx.stroke();
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 1.8 * s;
    ctx.stroke();
  }

  // Low, wide level meter under the rings.
  const bars = 56;
  const barWidth = (w * 0.42) / bars;
  const barGradient = ctx.createLinearGradient(cx - w * 0.21, 0, cx + w * 0.21, 0);
  barGradient.addColorStop(0, 'rgba(129, 140, 248, 0)');
  barGradient.addColorStop(0.5, 'rgba(165, 180, 252, 0.6)');
  barGradient.addColorStop(1, 'rgba(129, 140, 248, 0)');
  ctx.fillStyle = barGradient;
  ctx.globalAlpha = 1;
  ctx.beginPath();
  for (let bar = 0; bar < bars; bar += 1) {
    const level =
      0.5 + 0.5 * Math.sin(t * 7.1 + bar * 0.9) * Math.sin(t * 2.3 + bar * 0.37);
    const height = h * (0.006 + 0.05 * level * envelope);
    const x = cx - w * 0.21 + bar * barWidth;
    ctx.roundRect(x + barWidth * 0.2, h * 0.86 - height / 2, barWidth * 0.6, height, barWidth * 0.3);
  }
  ctx.fill();

  // Floating depth particles.
  for (const particle of STUDIO_PARTICLES) {
    const y = wrap(particle.y * h * 1.1 - t * h * (0.008 + particle.depth * 0.02), h * 1.1) - h * 0.05;
    const x = particle.x * w + Math.sin(t * 0.3 + particle.phase) * 14 * s * particle.depth;
    const radius = (1.5 + particle.depth * 5) * s;
    drawSprite(ctx, glowSprite('#c4b5fd'), x, y, radius * 2.4, 0.12 + particle.depth * 0.4);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
};

// ─── 4. Editorial Arch ──────────────────────────────────────────────────────────────────────────

const ARCH_FLOOR = 0.8;

function archPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  top: number,
  width: number,
  bottom: number,
  shear = 0,
): void {
  // An arched opening; `shear` slants it like light projected at an angle.
  const radius = width / 2;
  const springLine = top + radius;
  ctx.moveTo(x, bottom);
  ctx.lineTo(x + shear * (bottom - springLine), springLine);
  const steps = 18;
  for (let step = 0; step <= steps; step += 1) {
    const angle = Math.PI + (step / steps) * Math.PI;
    const px = x + radius + Math.cos(angle) * radius;
    const py = springLine + Math.sin(angle) * radius;
    ctx.lineTo(px + shear * (bottom - py), py);
  }
  ctx.lineTo(x + width, bottom);
  ctx.closePath();
}

function drawArchWall(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const floorY = h * ARCH_FLOOR;
  const wall = ctx.createLinearGradient(0, 0, 0, floorY);
  wall.addColorStop(0, '#5b4434');
  wall.addColorStop(1, '#7d6249');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, w, floorY);

  const floor = ctx.createLinearGradient(0, floorY, 0, h);
  floor.addColorStop(0, '#6b533f');
  floor.addColorStop(1, '#3a2b20');
  ctx.fillStyle = floor;
  ctx.fillRect(0, floorY, w, h - floorY);

  // Plaster grain.
  const random = mulberry32(4404);
  for (let speck = 0; speck < (w * h) / 900; speck += 1) {
    const shade = random();
    ctx.fillStyle = shade > 0.5 ? 'rgba(255, 240, 220, 0.05)' : 'rgba(30, 18, 10, 0.06)';
    ctx.fillRect(random() * w, random() * h, 1 + random() * 2, 1 + random() * 2);
  }

  // Cornice and skirting lines.
  ctx.fillStyle = 'rgba(30, 20, 14, 0.35)';
  ctx.fillRect(0, h * 0.1, w, Math.max(1, h * 0.006));
  ctx.fillRect(0, floorY - h * 0.004, w, Math.max(1, h * 0.008));
}

/** A strip of deep arched doorways, `2w` wide for seamless parallax. */
function drawDoorways(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const spacing = w / 8;
  for (let index = 0; index < 8; index += 1) {
    const x = index * spacing + spacing * 0.3;
    const width = spacing * 0.4;
    const interior = ctx.createLinearGradient(0, h * 0.36, 0, h);
    interior.addColorStop(0, '#120c08');
    interior.addColorStop(1, '#2a1c13');
    ctx.fillStyle = interior;
    ctx.beginPath();
    archPath(ctx, x, h * 0.36, width, h);
    ctx.fill();
  }
}

const renderEditorialArch: SceneRenderer = (ctx, t, w, h) => {
  const floorY = h * ARCH_FLOOR;
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(cachedLayer(`arch-wall:${w}x${h}`, w, h, drawArchWall), 0, 0);

  const pan = t * w * 0.012;
  const doorways = cachedLayer(`arch-doors:${w}x${h}`, w * 2, floorY, drawDoorways);

  // Sunlight through an unseen arcade: sheared arch-shaped patches sliding across the wall.
  const spacing = w / 4;
  const shear = 0.55 + 0.12 * Math.sin(t * 0.18);
  const lightOffset = wrap(-pan + t * w * 0.004, spacing);
  ctx.save();
  ctx.beginPath();
  for (let index = -2; index < 6; index += 1) {
    archPath(ctx, index * spacing + lightOffset, h * 0.18, spacing * 0.62, floorY, shear);
  }
  ctx.clip();
  const sun = ctx.createLinearGradient(0, 0, w, h);
  sun.addColorStop(0, '#f8e7c9');
  sun.addColorStop(1, '#e2c49c');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, floorY);
  ctx.restore();

  // The same light continuing across the floor toward the viewer.
  ctx.save();
  ctx.beginPath();
  for (let index = -2; index < 6; index += 1) {
    const x = index * spacing + lightOffset;
    const width = spacing * 0.62;
    ctx.moveTo(x, floorY);
    ctx.lineTo(x + width, floorY);
    ctx.lineTo(x + width - shear * h * 0.5, h);
    ctx.lineTo(x - shear * h * 0.5, h);
    ctx.closePath();
  }
  ctx.fillStyle = 'rgba(240, 214, 175, 0.55)';
  ctx.fill();
  ctx.restore();

  // Doorways sit on the wall plane (pan with it), drawn over the light so they stay deep.
  const doorOffset = wrap(pan * 0.6, doorways.width / 2);
  ctx.drawImage(doorways, -doorOffset, 0);
  ctx.drawImage(doorways, doorways.width / 2 - doorOffset, 0);

  // Warm bounce near the floor.
  const bounce = ctx.createLinearGradient(0, floorY - h * 0.25, 0, floorY);
  bounce.addColorStop(0, 'rgba(255, 210, 160, 0)');
  bounce.addColorStop(1, 'rgba(255, 210, 160, 0.1)');
  ctx.fillStyle = bounce;
  ctx.fillRect(0, floorY - h * 0.25, w, h * 0.25);

  // Foreground columns: faster parallax, near-black, with floor shadows.
  const columnSpacing = w * 0.55;
  const columnWidth = w * 0.06;
  const columnOffset = wrap(-pan * 2.2, columnSpacing);
  for (let index = -1; index < 3; index += 1) {
    const x = index * columnSpacing + columnOffset;
    ctx.fillStyle = 'rgba(16, 10, 6, 0.55)';
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + columnWidth, h);
    ctx.lineTo(x + columnWidth + shear * h * 0.35, floorY + h * 0.03);
    ctx.lineTo(x + shear * h * 0.35, floorY + h * 0.03);
    ctx.closePath();
    ctx.fill();

    const column = ctx.createLinearGradient(x, 0, x + columnWidth, 0);
    column.addColorStop(0, '#1a110b');
    column.addColorStop(0.35, '#2e2016');
    column.addColorStop(1, '#0c0805');
    ctx.fillStyle = column;
    ctx.fillRect(x, 0, columnWidth, h);
    ctx.fillRect(x - columnWidth * 0.18, h * 0.06, columnWidth * 1.36, h * 0.025);
  }
};

// ─── Registry ───────────────────────────────────────────────────────────────────────────────────

export const PROCEDURAL_SCENES: Readonly<Record<ProceduralSceneId, ProceduralScene>> = {
  'scene-golden-coast': { id: 'scene-golden-coast', renderFrame: renderGoldenCoast },
  'scene-neon-city': { id: 'scene-neon-city', renderFrame: renderNeonCity },
  'scene-studio-voice': { id: 'scene-studio-voice', renderFrame: renderStudioVoice },
  'scene-editorial-arch': { id: 'scene-editorial-arch', renderFrame: renderEditorialArch },
};

/** Renders one frame of a scene, resetting canvas state first so scenes never leak into each other. */
export function renderProceduralFrame(
  ctx: CanvasRenderingContext2D,
  sceneId: ProceduralSceneId,
  timeInClipSec: number,
  width: number,
  height: number,
): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  PROCEDURAL_SCENES[sceneId].renderFrame(ctx, timeInClipSec, width, height);
}
