import { describe, expect, it } from 'vitest';
import { WebmProgressReader } from '../engine/webmProgress';
import { seededRandom } from './helpers';

/** EBML element: id bytes + size (1-byte when < 127, else 8-byte, or unknown) + payload. */
function element(id: number[], payload: number[], unknownSize = false): number[] {
  if (unknownSize) return [...id, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, ...payload];
  if (payload.length < 127) return [...id, 0x80 | payload.length, ...payload];
  const size = payload.length;
  return [...id, 0x01, 0, 0, 0, (size >>> 24) & 255, (size >>> 16) & 255, (size >>> 8) & 255, size & 255, ...payload];
}

function simpleBlock(relativeMs: number, frameBytes: number): number[] {
  const rel = relativeMs & 0xffff;
  // Frame data full of 0xA3 / 0x1F bytes proves payloads are skipped, not scanned for IDs.
  const frame = Array.from({ length: frameBytes }, (_, index) => (index % 2 ? 0xa3 : 0x1f));
  return element([0xa3], [0x81, rel >> 8, rel & 255, 0x80, ...frame]);
}

function cluster(timecodeMs: number, blocks: number[][]): number[] {
  const timecode = element([0xe7], [timecodeMs >> 8, timecodeMs & 255]);
  return element([0x1f, 0x43, 0xb6, 0x75], [...timecode, ...blocks.flat()], true);
}

/** A live-style recording: unknown-size Segment and Clusters, 1ms timecode scale. */
function recording(): { bytes: Uint8Array; lastClusterStart: number } {
  const header = element([0x1a, 0x45, 0xdf, 0xa3], [0x42, 0x86, 0x81, 0x01]);
  const segmentHeader = [0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
  const info = element([0x15, 0x49, 0xa9, 0x66], element([0x2a, 0xd7, 0xb1], [0x0f, 0x42, 0x40]));
  const tracks = element([0x16, 0x54, 0xae, 0x6b], [0xae, 0x83, 0xd7, 0x81, 0x01]);
  const first = cluster(0, [simpleBlock(0, 300), simpleBlock(33, 40), simpleBlock(66, 900)]);
  const second = cluster(1000, [simpleBlock(0, 50), simpleBlock(33, 50)]);
  const third = cluster(2000, [simpleBlock(0, 60), simpleBlock(-5, 10), simpleBlock(66, 2000)]);
  const bytes = [...header, ...segmentHeader, ...info, ...tracks, ...first, ...second, ...third];
  return { bytes: Uint8Array.from(bytes), lastClusterStart: bytes.length - third.length };
}

describe('WebmProgressReader', () => {
  it('tracks the latest encoded timestamp across clusters', () => {
    const reader = new WebmProgressReader();
    reader.push(recording().bytes);
    expect(reader.latestMs).toBe(2066);
  });

  it('gives the same answer however the stream is chunked, without scanning frame data', () => {
    const { bytes } = recording();
    const random = seededRandom(7);
    for (let run = 0; run < 50; run += 1) {
      const reader = new WebmProgressReader();
      let at = 0;
      while (at < bytes.length) {
        const size = 1 + Math.floor(random() * 400);
        reader.push(bytes.subarray(at, at + size));
        at += size;
      }
      expect(reader.latestMs).toBe(2066);
    }
  });

  it('reports progress as data arrives', () => {
    const { bytes, lastClusterStart } = recording();
    const reader = new WebmProgressReader();
    reader.push(bytes.subarray(0, lastClusterStart));
    expect(reader.latestMs).toBe(1033);
    reader.push(bytes.subarray(lastClusterStart));
    expect(reader.latestMs).toBe(2066);
  });
});
