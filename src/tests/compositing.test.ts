import { describe, expect, it } from 'vitest';
import { easeOutCubic, overlayAppearance, overlayFrameKey } from '../engine/canvasFallback';
import { fitContain } from '../engine/compositing';
import { makeOverlay } from './helpers';

describe('fitContain', () => {
  it('fills the frame with 16:9 sources', () => {
    expect(fitContain(1920, 1080)).toEqual([1, 1]);
  });

  it('pillarboxes narrower sources and letterboxes wider ones', () => {
    expect(fitContain(1440, 1080)).toEqual([0.75, 1]);
    const [portraitW, portraitH] = fitContain(1080, 1920);
    expect(portraitW).toBeCloseTo(0.31640625, 6);
    expect(portraitH).toBe(1);
    const [wideW, wideH] = fitContain(2560, 1080);
    expect(wideW).toBe(1);
    expect(wideH).toBeCloseTo(0.75, 6);
  });

  it('treats unknown sizes as full frame', () => {
    expect(fitContain(0, 0)).toEqual([1, 1]);
  });
});

describe('overlayAppearance', () => {
  // 2s element starting at 1s with 0.5s fades.
  const overlay = { ...makeOverlay('o', 1, 2), fadeIn: 0.5, fadeOut: 0.5 };

  it('is hidden outside its time range', () => {
    expect(overlayAppearance(overlay, 0.99).visible).toBe(false);
    expect(overlayAppearance(overlay, 3).visible).toBe(false);
  });

  it('eases in, holds, then eases out', () => {
    expect(overlayAppearance(overlay, 1).opacity).toBe(0);
    expect(overlayAppearance(overlay, 1.25).opacity).toBeCloseTo(easeOutCubic(0.5), 6);
    expect(overlayAppearance(overlay, 2).opacity).toBe(1);
    expect(overlayAppearance(overlay, 2.75).opacity).toBeCloseTo(easeOutCubic(0.5), 6);
  });

  it('reports linear progress for karaoke captions', () => {
    expect(overlayAppearance(overlay, 2).progress).toBeCloseTo(0.5, 6);
  });

  it('scales fades down when they are longer than the element', () => {
    const short = { ...overlay, duration: 0.5, fadeIn: 1, fadeOut: 1 };
    // Fades become 0.25s each, so the midpoint is fully visible.
    expect(overlayAppearance(short, 1.25).opacity).toBeCloseTo(1, 6);
  });

  it('eases with a cubic ease-out curve', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBe(0.875);
  });
});

describe('overlayFrameKey', () => {
  const lowerThird = { ...makeOverlay('lt', 1, 4), fadeIn: 0.5, fadeOut: 0.5 };

  it('is empty when nothing is visible', () => {
    expect(overlayFrameKey([lowerThird], 0.5)).toBe('');
  });

  it('stays the same while a static element holds, so the layer is not redrawn', () => {
    expect(overlayFrameKey([lowerThird], 2)).toBe(overlayFrameKey([lowerThird], 3.4));
  });

  it('changes while fading and when the karaoke word advances', () => {
    expect(overlayFrameKey([lowerThird], 1.2)).not.toBe(overlayFrameKey([lowerThird], 1.3));
    const caption = { ...lowerThird, id: 'cap', template: 'caption-bar' as const, title: 'one two three four' };
    expect(overlayFrameKey([caption], 2)).not.toBe(overlayFrameKey([caption], 3));
  });
});
