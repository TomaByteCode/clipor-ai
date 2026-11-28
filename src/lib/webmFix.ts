/**
 * Lightweight, zero-dependency EBML patcher that ensures MediaRecorder WebM outputs
 * carry an explicit Duration (0x4489) element inside Segment > Info (0x1549A966).
 *
 * Chromium's MediaRecorder omits Duration in streaming WebM files, which otherwise
 * causes <video> players and editors to report `duration === Infinity`.
 */

const ID_EBML = 0x1a45dfa3;
const ID_SEGMENT = 0x18538067;
const ID_SEEK_HEAD = 0x114d9b74;
const ID_INFO = 0x1549a966;
const ID_CLUSTER = 0x1f43b675;
const ID_TIMECODE_SCALE = 0x2ad7b1;
const ID_DURATION = 0x4489;

interface VintRead {
  /** Raw VINT including marker bit (used for EBML Element IDs). */
  raw: number;
  /** Value with leading VINT length bit masked out (used for sizes), or -1 if unknown size. */
  value: number;
  length: number;
}

function readVint(bytes: Uint8Array, offset: number): VintRead | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset];
  if (first === 0) return null;

  let length = 1;
  let mask = 0x80;
  while (length <= 8 && (first & mask) === 0) {
    length++;
    mask >>= 1;
  }
  if (length > 8 || offset + length > bytes.length) return null;

  let raw = first;
  let value = first & (mask - 1);
  let allOnes = value === mask - 1;

  for (let i = 1; i < length; i++) {
    const b = bytes[offset + i];
    raw = raw * 256 + b;
    value = value * 256 + b;
    if (b !== 0xff) allOnes = false;
  }

  return {
    raw,
    value: allOnes ? -1 : value,
    length,
  };
}

function encodeSizeVint8(size: number): Uint8Array {
  const out = new Uint8Array(8);
  out[0] = 0x01;
  let rem = size;
  for (let i = 7; i >= 1; i--) {
    out[i] = rem & 0xff;
    rem = Math.floor(rem / 256);
  }
  return out;
}

function readUint(bytes: Uint8Array, offset: number, len: number): number {
  let val = 0;
  for (let i = 0; i < len; i++) {
    val = val * 256 + bytes[offset + i];
  }
  return val;
}

/**
 * Patch or insert the EBML Info > Duration element on a WebM byte buffer.
 * Safely returns the original bytes unchanged if the layout is non-standard or already indexed by SeekHead.
 */
export function patchWebmDurationBytes(bytes: Uint8Array, durationMs: number): Uint8Array {
  if (!(durationMs > 0) || !Number.isFinite(durationMs) || bytes.length < 32) {
    return bytes;
  }

  // 1. Verify EBML header
  const ebmlId = readVint(bytes, 0);
  if (!ebmlId || ebmlId.raw !== ID_EBML) return bytes;
  const ebmlSize = readVint(bytes, ebmlId.length);
  if (!ebmlSize || ebmlSize.value < 0) return bytes;

  const segOffset = ebmlId.length + ebmlSize.length + ebmlSize.value;
  const segId = readVint(bytes, segOffset);
  if (!segId || segId.raw !== ID_SEGMENT) return bytes;
  const segSize = readVint(bytes, segOffset + segId.length);
  if (!segSize) return bytes;

  const segDataStart = segOffset + segId.length + segSize.length;
  let cursor = segDataStart;
  let hasSeekHead = false;

  // 2. Scan Segment children up to first Cluster
  while (cursor < bytes.length) {
    const id = readVint(bytes, cursor);
    if (!id) return bytes;
    const size = readVint(bytes, cursor + id.length);
    if (!size) return bytes;
    const bodyStart = cursor + id.length + size.length;

    if (id.raw === ID_CLUSTER) {
      break;
    }
    if (id.raw === ID_SEEK_HEAD) {
      hasSeekHead = true;
    }

    if (id.raw === ID_INFO && size.value >= 0 && bodyStart + size.value <= bytes.length) {
      const infoEnd = bodyStart + size.value;
      let timecodeScale = 1_000_000; // Default 1 ms in nanoseconds
      let durationElemOffset = -1;
      let durationDataOffset = -1;
      let durationDataLen = 0;

      let ic = bodyStart;
      while (ic < infoEnd) {
        const cid = readVint(bytes, ic);
        if (!cid) break;
        const csize = readVint(bytes, ic + cid.length);
        if (!csize || csize.value < 0) break;
        const cbody = ic + cid.length + csize.length;
        if (cbody + csize.value > infoEnd) break;

        if (cid.raw === ID_TIMECODE_SCALE && csize.value >= 1 && csize.value <= 8) {
          timecodeScale = readUint(bytes, cbody, csize.value) || 1_000_000;
        } else if (cid.raw === ID_DURATION && (csize.value === 4 || csize.value === 8)) {
          durationElemOffset = ic;
          durationDataOffset = cbody;
          durationDataLen = csize.value;
        }
        ic = cbody + csize.value;
      }

      const scaledDuration = (durationMs * 1_000_000) / timecodeScale;

      // Case A: Duration element already exists -> overwrite in-place (preserves all offsets!)
      if (durationElemOffset >= 0) {
        const copy = new Uint8Array(bytes);
        const dv = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
        if (durationDataLen === 4) {
          dv.setFloat32(durationDataOffset, scaledDuration, false);
        } else {
          dv.setFloat64(durationDataOffset, scaledDuration, false);
        }
        return copy;
      }

      // Case B: Duration missing. Only splice if Segment size is unknown (-1) and no SeekHead precedes Info.
      if (hasSeekHead || segSize.value !== -1) {
        return bytes;
      }

      const durElement = new Uint8Array(11);
      durElement[0] = 0x44;
      durElement[1] = 0x89;
      durElement[2] = 0x88; // VINT size = 8 bytes
      new DataView(durElement.buffer).setFloat64(3, scaledDuration, false);

      const oldInfoBody = bytes.subarray(bodyStart, infoEnd);
      const newInfoSize = oldInfoBody.length + durElement.length;
      const newSizeVint = encodeSizeVint8(newInfoSize);
      const infoIdBytes = bytes.subarray(cursor, cursor + id.length);

      const prefix = bytes.subarray(0, cursor);
      const suffix = bytes.subarray(infoEnd);
      const out = new Uint8Array(
        prefix.length + infoIdBytes.length + newSizeVint.length + newInfoSize + suffix.length,
      );

      let p = 0;
      out.set(prefix, p);
      p += prefix.length;
      out.set(infoIdBytes, p);
      p += infoIdBytes.length;
      out.set(newSizeVint, p);
      p += newSizeVint.length;
      out.set(oldInfoBody, p);
      p += oldInfoBody.length;
      out.set(durElement, p);
      p += durElement.length;
      out.set(suffix, p);

      return out;
    }

    if (size.value < 0) break;
    cursor = bodyStart + size.value;
  }

  return bytes;
}

export async function fixWebmDuration(
  blob: Blob,
  durationMs: number,
): Promise<Blob> {
  try {
    const buf = await blob.arrayBuffer();
    const patched = patchWebmDurationBytes(new Uint8Array(buf), durationMs);
    return new Blob([patched.buffer as ArrayBuffer], { type: blob.type || 'video/webm' });
  } catch {
    return blob;
  }
}
