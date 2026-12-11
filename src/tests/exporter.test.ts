import { describe, expect, it } from 'vitest';
import { estimateRemaining, pickRecorderFormat, snapshotFileName, videoExportFileName } from '../engine/exporter';

describe('export helpers', () => {
  it('prefers WebM VP9, then VP8, then MP4 (Safari)', () => {
    expect(pickRecorderFormat(() => true)?.mimeType).toBe('video/webm;codecs=vp9');
    expect(pickRecorderFormat((type) => type !== 'video/webm;codecs=vp9')?.label).toBe('WebM · VP8');
    const safari = pickRecorderFormat((type) => type === 'video/mp4');
    expect(safari).toMatchObject({ extension: 'mp4' });
    expect(safari && videoExportFileName(safari)).toBe('mini-studio-export.mp4');
    expect(pickRecorderFormat(() => false)).toBeNull();
  });

  it('names files after their content', () => {
    expect(snapshotFileName(3.4)).toBe('mini-studio-frame-00-03-12.png');
    expect(videoExportFileName({ mimeType: 'video/webm', extension: 'webm', label: 'WebM' })).toBe('mini-studio-export.webm');
  });

  it('estimates real-time render time left', () => {
    expect(estimateRemaining(0.25, 20)).toBe(15);
    expect(estimateRemaining(1.2, 20)).toBe(0);
    expect(estimateRemaining(-1, 20)).toBe(20);
  });
});
