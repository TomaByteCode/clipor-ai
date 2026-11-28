/**
 * Pure browser-compatible 16-bit PCM RIFF WAV encoder and header inspector.
 * Produces standard audio/wav files playable in Firefox, Chromium, Safari, and desktop editors.
 */

export const KOKORO_SAMPLE_RATE = 24000;

export function encodeWavBytes(
  samples: Float32Array,
  sampleRate: number = KOKORO_SAMPLE_RATE,
): Uint8Array {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // RIFF chunk descriptor
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');

  // fmt sub-chunk
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  // data sub-chunk
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

export function encodeWavBlob(
  samples: Float32Array,
  sampleRate: number = KOKORO_SAMPLE_RATE,
): Blob {
  const bytes = encodeWavBytes(samples, sampleRate);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/wav' });
}

export interface WavHeaderInfo {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  numSamples: number;
  duration: number;
}

export function readWavInfo(bytes: Uint8Array): WavHeaderInfo {
  if (bytes.byteLength < 44) {
    throw new Error('Invalid WAV buffer: shorter than 44 bytes.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Invalid WAV header signature.');
  }
  const numChannels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const bitsPerSample = view.getUint16(34, true);
  const dataSize = view.getUint32(40, true);
  const bytesPerSample = (bitsPerSample / 8) * numChannels;
  const numSamples = bytesPerSample > 0 ? Math.floor(dataSize / bytesPerSample) : 0;
  return {
    sampleRate,
    numChannels,
    bitsPerSample,
    numSamples,
    duration: sampleRate > 0 ? numSamples / sampleRate : 0,
  };
}
