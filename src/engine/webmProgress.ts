/**
 * Streaming reader that tracks how far a MediaRecorder WebM stream has been encoded.
 *
 * Captured frames reach the encoder late (variable under load), and frames still queued when the
 * recorder stops are lost. Reading the latest block timestamp from the stream lets the exporter
 * stop exactly when the final frame has been written. Parses EBML sequentially across chunks:
 * Segment and Cluster (often unknown-size while live) are entered, Timecode and (Simple)Block
 * headers are read, and every other payload is skipped without buffering it.
 */

const ID = {
  ebml: 0x1a45dfa3,
  segment: 0x18538067,
  info: 0x1549a966,
  timecodeScale: 0x2ad7b1,
  cluster: 0x1f43b675,
  timecode: 0xe7,
  simpleBlock: 0xa3,
  blockGroup: 0xa0,
  block: 0xa1,
} as const;

/** Elements whose children we need, so we step inside instead of skipping. */
const CONTAINERS: ReadonlySet<number> = new Set([ID.segment, ID.info, ID.cluster, ID.blockGroup]);

interface VInt {
  value: number;
  length: number;
  unknown: boolean;
}

/** Reads an EBML variable-length integer; `keepMarker` for element IDs. Null if more bytes are needed. */
function readVInt(bytes: Uint8Array, at: number, keepMarker: boolean): VInt | null {
  const first = bytes[at];
  if (first === undefined) return null;
  let length = 1;
  let mask = 0x80;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 8) return { value: 0, length: 1, unknown: false }; // invalid byte: skip it
  if (at + length > bytes.length) return null;
  let value = keepMarker ? first : first & (mask - 1);
  let allOnes = (first & (mask - 1)) === mask - 1;
  for (let index = 1; index < length; index += 1) {
    const byte = bytes[at + index] ?? 0;
    value = value * 256 + byte;
    allOnes &&= byte === 0xff;
  }
  return { value, length, unknown: !keepMarker && allOnes };
}

function readUint(bytes: Uint8Array, at: number, length: number): number {
  let value = 0;
  for (let index = 0; index < length; index += 1) value = value * 256 + (bytes[at + index] ?? 0);
  return value;
}

export class WebmProgressReader {
  /** Latest block timestamp seen, in milliseconds from the start of the recording. */
  latestMs = Number.NEGATIVE_INFINITY;

  private pending = new Uint8Array(0);
  private skip = 0;
  private clusterTimecode = 0;
  private timecodeScaleMs = 1;

  push(chunk: Uint8Array): void {
    let bytes = chunk;
    if (this.skip > 0) {
      const skipped = Math.min(this.skip, bytes.length);
      this.skip -= skipped;
      bytes = bytes.subarray(skipped);
    }
    if (bytes.length === 0) return;
    const merged = new Uint8Array(this.pending.length + bytes.length);
    merged.set(this.pending);
    merged.set(bytes, this.pending.length);
    this.pending = merged.subarray(this.parse(merged));
  }

  /** Parses as far as possible; returns how many bytes were consumed. */
  private parse(bytes: Uint8Array): number {
    let at = 0;
    while (at < bytes.length) {
      const id = readVInt(bytes, at, true);
      if (!id) break;
      const size = readVInt(bytes, at + id.length, false);
      if (!size) break;
      const body = at + id.length + size.length;

      if (CONTAINERS.has(id.value) || (size.unknown && id.value !== ID.ebml)) {
        at = body; // step inside
        continue;
      }
      if (id.value === ID.timecode || id.value === ID.timecodeScale) {
        if (body + size.value > bytes.length) break;
        const value = readUint(bytes, body, size.value);
        if (id.value === ID.timecode) this.clusterTimecode = value;
        else this.timecodeScaleMs = value / 1e6;
        at = body + size.value;
        continue;
      }
      if (id.value === ID.simpleBlock || id.value === ID.block) {
        const track = readVInt(bytes, body, false);
        if (!track || body + track.length + 2 > bytes.length) break;
        const high = bytes[body + track.length] ?? 0;
        const low = bytes[body + track.length + 1] ?? 0;
        const relative = ((high << 8) | low) << 16 >> 16; // signed 16-bit
        this.latestMs = Math.max(this.latestMs, (this.clusterTimecode + relative) * this.timecodeScaleMs);
      }
      // Skip the payload, possibly into later chunks.
      const end = body + size.value;
      if (end > bytes.length) {
        this.skip = end - bytes.length;
        return bytes.length;
      }
      at = end;
    }
    return at;
  }
}
