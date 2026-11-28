import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPORT_FPS,
  describeWebmCodec,
  detectExportCompatibility,
  getExportDimensions,
  getVideoBitrate,
} from '../src/lib/videoExport.ts';
import { patchWebmDurationBytes } from '../src/lib/webmFix.ts';

test('getExportDimensions returns exact 720p and 1080p dimensions at 30 FPS across aspect ratios', () => {
  assert.equal(EXPORT_FPS, 30);
  assert.deepEqual(getExportDimensions('9:16', '720p'), { width: 720, height: 1280 });
  assert.deepEqual(getExportDimensions('1:1', '720p'), { width: 720, height: 720 });
  assert.deepEqual(getExportDimensions('16:9', '720p'), { width: 1280, height: 720 });

  assert.deepEqual(getExportDimensions('9:16', '1080p'), { width: 1080, height: 1920 });
  assert.deepEqual(getExportDimensions('1:1', '1080p'), { width: 1080, height: 1080 });
  assert.deepEqual(getExportDimensions('16:9', '1080p'), { width: 1920, height: 1080 });

  assert.ok(getVideoBitrate('1080p') > getVideoBitrate('720p'));
});

test('detectExportCompatibility accurately detects VP8+Opus, VP9+Opus fallback, and unsupported browsers', () => {
  const universal = detectExportCompatibility({
    hasMediaRecorder: true,
    hasCaptureStream: true,
    hasAudioContext: true,
    isTypeSupported: (m) => m.includes('vp9') || m.includes('vp8') || m === 'video/webm',
  });
  assert.equal(universal.supported, true);
  assert.equal(universal.audioSupported, true);
  assert.equal(universal.audioVideoMime, 'video/webm;codecs=vp8,opus');
  assert.equal(universal.codecLabel, 'WebM (VP8 + Opus)');

  const vp9Only = detectExportCompatibility({
    hasMediaRecorder: true,
    hasCaptureStream: true,
    hasAudioContext: true,
    isTypeSupported: (m) => m.includes('vp9'),
  });
  assert.equal(vp9Only.supported, true);
  assert.equal(vp9Only.audioSupported, true);
  assert.equal(vp9Only.audioVideoMime, 'video/webm;codecs=vp9,opus');
  assert.equal(vp9Only.codecLabel, 'WebM (VP9 + Opus)');

  const unsupported = detectExportCompatibility({
    hasMediaRecorder: true,
    hasCaptureStream: true,
    hasAudioContext: true,
    isTypeSupported: () => false,
  });
  assert.equal(unsupported.supported, false);
  assert.equal(describeWebmCodec(null), 'Unsupported');
});

test('patchWebmDurationBytes injects Duration (0x4489) into streaming WebM Info header', () => {
  // Minimal valid EBML + Segment (unknown size) + Info (TimecodeScale = 1,000,000) + Cluster
  const sampleWebm = new Uint8Array([
    // EBML Header (ID 0x1A45DFA3, size 4 -> 0x84, DocType 'webm' simplified)
    0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x82, 0x81, 0x01,
    // Segment (ID 0x18538067, unknown 8-byte size 0x01FFFFFFFFFFFFFF)
    0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    // Info (ID 0x1549A966, size 7 -> 0x87: TimecodeScale 0x2AD7B1 size 3 = 0x0F4240 = 1,000,000)
    0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40,
    // Cluster (ID 0x1F43B675, unknown size)
    0x1f, 0x43, 0xb6, 0x75, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
  ]);

  const patched = patchWebmDurationBytes(sampleWebm, 6500);
  assert.ok(patched.length > sampleWebm.length, 'Expected Duration element to be inserted');

  // Locate 0x44 0x89 0x88 inside patched buffer and read big-endian float64
  let foundDuration = -1;
  for (let i = 0; i < patched.length - 11; i++) {
    if (patched[i] === 0x44 && patched[i + 1] === 0x89 && patched[i + 2] === 0x88) {
      foundDuration = new DataView(patched.buffer, patched.byteOffset + i + 3, 8).getFloat64(0, false);
      break;
    }
  }
  assert.equal(foundDuration, 6500);

  // Re-patching an already patched WebM updates Duration in-place without growing the buffer
  const repatched = patchWebmDurationBytes(patched, 9250);
  assert.equal(repatched.length, patched.length);
});
