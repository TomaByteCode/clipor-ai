const TARGET_SAMPLE_RATE = 16000;

/**
 * Decode a local video/audio File and resample to 16 kHz mono Float32Array
 * suitable for Whisper inference. Runs entirely in the browser via Web Audio API.
 */
export async function extractAudio16kMono(
  file: File,
  signal?: AbortSignal,
): Promise<Float32Array> {
  if (signal?.aborted) {
    throw new DOMException('Transcription cancelled.', 'AbortError');
  }

  const arrayBuffer = await file.arrayBuffer();
  if (signal?.aborted) {
    throw new DOMException('Transcription cancelled.', 'AbortError');
  }

  const audioCtx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    throw new Error(
      'Could not extract audio from this video. Make sure the file contains a supported audio track.',
    );
  } finally {
    await audioCtx.close().catch(() => undefined);
  }

  if (signal?.aborted) {
    throw new DOMException('Transcription cancelled.', 'AbortError');
  }

  if (decoded.duration <= 0 || decoded.length === 0) {
    throw new Error('The uploaded video has an empty audio track.');
  }

  const targetLength = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE));
  const offline = new OfflineAudioContext(1, targetLength, TARGET_SAMPLE_RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start(0);

  const rendered = await offline.startRendering();
  if (signal?.aborted) {
    throw new DOMException('Transcription cancelled.', 'AbortError');
  }

  // Copy so the returned Float32Array has its own transferable ArrayBuffer.
  return new Float32Array(rendered.getChannelData(0));
}
