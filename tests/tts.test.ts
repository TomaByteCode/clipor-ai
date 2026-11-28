import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KOKORO_VOICES,
  clampSpeed,
  concatWaveforms,
  normalizeForKokoro,
  splitNarrationSentences,
} from '../src/lib/tts.ts';
import { kokoroPhonemize } from '../src/lib/phonemize.ts';
import { KOKORO_SAMPLE_RATE, encodeWavBytes, readWavInfo } from '../src/lib/wav.ts';

test('Kokoro text normalizer and eSpeak-NG phonemizer handle numbers, currencies, and US/UK accents', async () => {
  assert.equal(normalizeForKokoro('Dr. Smith paid $12.50 at 9:05.'), 'Doctor Smith paid 12 dollars and 50 cents at 9 oh 5.');
  const us = await kokoroPhonemize('Hello world, welcome to Clipor AI!', 'en-us');
  const uk = await kokoroPhonemize('Hello world, welcome to Clipor AI!', 'en-gb');
  assert.ok(us.length > 10);
  assert.ok(uk.length > 10);
  assert.notEqual(us, uk);
});

test('sentence splitter keeps chunks within Kokoro token window and speed clamping works', () => {
  const longText = `${'Ocean currents transport warm water across thousands of miles, shaping weather and marine ecosystems, '.repeat(5)}and sustaining life.`;
  const chunks = splitNarrationSentences(longText);
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 240, `Chunk exceeded 240 chars: ${chunk.length}`);
  }
  assert.equal(clampSpeed(0.1), 0.5);
  assert.equal(clampSpeed(3.5), 2.0);
  assert.equal(clampSpeed(1.24), 1.2);
  assert.ok(KOKORO_VOICES.length >= 8);
});

test('WAV encoder writes valid 24kHz 16-bit mono PCM and waveform stitcher computes exact duration', () => {
  const c1 = new Float32Array(KOKORO_SAMPLE_RATE); // 1.0s
  const c2 = new Float32Array(KOKORO_SAMPLE_RATE / 2); // 0.5s
  c1.fill(0.25);
  c2.fill(-0.25);

  const stitched = concatWaveforms([c1, c2], KOKORO_SAMPLE_RATE, 0.1);
  assert.ok(Math.abs(stitched.duration - 1.6) < 1e-6);

  const wav = encodeWavBytes(stitched.samples, stitched.sampleRate);
  const info = readWavInfo(wav);
  assert.equal(info.sampleRate, 24000);
  assert.equal(info.numChannels, 1);
  assert.equal(info.bitsPerSample, 16);
  assert.ok(Math.abs(info.duration - 1.6) < 1e-6);
});
