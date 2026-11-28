import { compileStoryboard } from './animation/compiler.ts';
import { canvas2DRenderer } from './animation/renderer2d.ts';
import type { SceneRenderer } from './animation/types.ts';
import { fixWebmDuration } from './webmFix.ts';
import type { StoryboardScene } from './storyboard.ts';
import type { Ratio } from '../types.ts';

export const EXPORT_FPS = 30;

export type ExportResolution = '720p' | '1080p';

export interface ExportDimensions {
  width: number;
  height: number;
}

export function getExportDimensions(
  ratio: Ratio,
  resolution: ExportResolution,
): ExportDimensions {
  const shortSide = resolution === '1080p' ? 1080 : 720;
  const longSide = resolution === '1080p' ? 1920 : 1280;

  if (ratio === '9:16') return { width: shortSide, height: longSide };
  if (ratio === '1:1') return { width: shortSide, height: shortSide };
  return { width: longSide, height: shortSide };
}

export function getVideoBitrate(resolution: ExportResolution): number {
  return resolution === '1080p' ? 8_000_000 : 5_000_000;
}

const AUDIO_VIDEO_MIMES = [
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9,opus',
  'video/webm',
] as const;

const VIDEO_ONLY_MIMES = [
  'video/webm;codecs=vp8',
  'video/webm;codecs=vp9',
  'video/webm',
] as const;

export function describeWebmCodec(mimeType: string | null): string {
  if (!mimeType) return 'Unsupported';
  if (mimeType.includes('vp9') && mimeType.includes('opus')) return 'WebM (VP9 + Opus)';
  if (mimeType.includes('vp8') && mimeType.includes('opus')) return 'WebM (VP8 + Opus)';
  if (mimeType.includes('vp9')) return 'WebM (VP9)';
  if (mimeType.includes('vp8')) return 'WebM (VP8)';
  return 'WebM';
}

export interface ExportProbeEnv {
  hasMediaRecorder: boolean;
  hasCaptureStream: boolean;
  hasAudioContext: boolean;
  isTypeSupported: (mime: string) => boolean;
}

export interface ExportCompatibility {
  supported: boolean;
  audioSupported: boolean;
  audioVideoMime: string | null;
  videoOnlyMime: string | null;
  codecLabel: string;
  reason: string | null;
}

export function detectExportCompatibility(env?: ExportProbeEnv): ExportCompatibility {
  const probe: ExportProbeEnv = env ?? {
    hasMediaRecorder: typeof MediaRecorder !== 'undefined',
    hasCaptureStream:
      typeof HTMLCanvasElement !== 'undefined' &&
      typeof HTMLCanvasElement.prototype.captureStream === 'function',
    hasAudioContext:
      typeof AudioContext !== 'undefined' ||
      typeof (globalThis as { webkitAudioContext?: unknown }).webkitAudioContext !== 'undefined',
    isTypeSupported: (m: string) =>
      typeof MediaRecorder !== 'undefined' &&
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(m),
  };

  if (!probe.hasCaptureStream) {
    return {
      supported: false,
      audioSupported: false,
      audioVideoMime: null,
      videoOnlyMime: null,
      codecLabel: 'Unsupported',
      reason: 'This browser does not support HTMLCanvasElement.captureStream(). Use Chromium or Firefox.',
    };
  }

  if (!probe.hasMediaRecorder) {
    return {
      supported: false,
      audioSupported: false,
      audioVideoMime: null,
      videoOnlyMime: null,
      codecLabel: 'Unsupported',
      reason: 'This browser does not support MediaRecorder video encoding. Use Chromium or Firefox.',
    };
  }

  const audioVideoMime = AUDIO_VIDEO_MIMES.find((m) => probe.isTypeSupported(m)) ?? null;
  const videoOnlyMime = VIDEO_ONLY_MIMES.find((m) => probe.isTypeSupported(m)) ?? null;

  if (!audioVideoMime && !videoOnlyMime) {
    return {
      supported: false,
      audioSupported: false,
      audioVideoMime: null,
      videoOnlyMime: null,
      codecLabel: 'Unsupported',
      reason: 'WebM video encoding is not supported in this browser. Open Clipor AI in Firefox or Chromium.',
    };
  }

  const primaryMime = audioVideoMime ?? videoOnlyMime;
  return {
    supported: true,
    audioSupported: Boolean(audioVideoMime && probe.hasAudioContext),
    audioVideoMime,
    videoOnlyMime: videoOnlyMime ?? audioVideoMime,
    codecLabel: describeWebmCodec(primaryMime),
    reason: null,
  };
}

export interface ExportProgressInfo {
  elapsed: number;
  totalDuration: number;
  percent: number;
  renderedFrames: number;
}

export interface ExportStoryboardOptions {
  scenes: StoryboardScene[];
  captions: boolean;
  ratio: Ratio;
  resolution: ExportResolution;
  audioUrl?: string | null;
  includeAudio: boolean;
  renderer?: SceneRenderer;
  signal?: AbortSignal;
  onProgress?: (info: ExportProgressInfo) => void;
}

export interface ExportVideoResult {
  blob: Blob;
  mimeType: string;
  codecLabel: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  sizeBytes: number;
  hasAudio: boolean;
}

/**
 * Render and encode a real synchronized WebM video at 720p or 1080p @ 30 FPS
 * completely inside the browser (works in both Firefox and Chromium without COOP/COEP).
 */
export async function exportStoryboardWebm(
  options: ExportStoryboardOptions,
): Promise<ExportVideoResult> {
  const {
    scenes,
    captions,
    ratio,
    resolution,
    audioUrl,
    includeAudio,
    renderer = canvas2DRenderer,
    signal,
    onProgress,
  } = options;

  if (signal?.aborted) {
    throw new DOMException('Video export cancelled.', 'AbortError');
  }

  const compat = detectExportCompatibility();
  if (!compat.supported) {
    throw new Error(compat.reason ?? 'WebM video export is not supported in this browser.');
  }

  const timeline = compileStoryboard(scenes, captions);
  if (timeline.scenes.length === 0 || timeline.totalDuration <= 0) {
    throw new Error('Add or generate at least one storyboard scene before exporting.');
  }

  const { width, height } = getExportDimensions(ratio, resolution);
  const wantAudio = Boolean(includeAudio && audioUrl && compat.audioSupported);

  let audioCtx: AudioContext | null = null;
  let audioBuffer: AudioBuffer | null = null;

  if (wantAudio && audioUrl) {
    const res = await fetch(audioUrl);
    if (!res.ok) {
      throw new Error('Could not read generated narration audio for video muxing.');
    }
    const rawAudio = await res.arrayBuffer();
    if (signal?.aborted) {
      throw new DOMException('Video export cancelled.', 'AbortError');
    }
    audioCtx = new AudioContext();
    try {
      audioBuffer = await audioCtx.decodeAudioData(rawAudio.slice(0));
    } catch {
      await audioCtx.close().catch(() => undefined);
      throw new Error('Failed to decode narration audio track for WebM export.');
    }
  }

  if (signal?.aborted) {
    if (audioCtx) await audioCtx.close().catch(() => undefined);
    throw new DOMException('Video export cancelled.', 'AbortError');
  }

  if (audioCtx && audioCtx.state === 'suspended') {
    await Promise.race([
      audioCtx.resume().catch(() => undefined),
      new Promise((r) => setTimeout(r, 400)),
    ]);
  }
  if (audioCtx && audioCtx.state === 'running') {
    const clockBefore = audioCtx.currentTime;
    await new Promise((r) => setTimeout(r, 50));
    if (audioCtx.currentTime <= clockBefore) {
      // AudioContext clock is frozen (e.g. headless OS with no audio sink); degrade cleanly to video-only.
      await audioCtx.close().catch(() => undefined);
      audioCtx = null;
      audioBuffer = null;
    }
  } else if (audioCtx) {
    await audioCtx.close().catch(() => undefined);
    audioCtx = null;
    audioBuffer = null;
  }

  const hasAudio = Boolean(audioCtx && audioBuffer);
  const mimeType = (hasAudio ? compat.audioVideoMime : compat.videoOnlyMime) ?? 'video/webm';
  const exportDuration =
    audioBuffer && hasAudio
      ? Math.max(timeline.totalDuration, audioBuffer.duration)
      : timeline.totalDuration;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // Must call getContext('2d') before captureStream() in Firefox.
  renderer.renderFrame(canvas, timeline, 0, { hideProgressBar: true });

  const canvasStream = canvas.captureStream(0) as MediaStream & {
    requestFrame?: () => void;
  };
  const videoTrack = canvasStream.getVideoTracks()[0] as
    | (MediaStreamTrack & { requestFrame?: () => void })
    | undefined;
  const pushCanvasFrame = () => {
    if (typeof videoTrack?.requestFrame === 'function') {
      videoTrack.requestFrame();
    } else if (typeof canvasStream.requestFrame === 'function') {
      canvasStream.requestFrame();
    }
  };
  const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

  let sourceNode: AudioBufferSourceNode | null = null;
  let silentKeepAlive: ConstantSourceNode | null = null;

  if (audioCtx && audioBuffer) {
    const dest = audioCtx.createMediaStreamDestination();
    // Keep a zero-amplitude signal connected so the Opus stream stays continuous if scenes outlast speech.
    if (typeof audioCtx.createConstantSource === 'function') {
      silentKeepAlive = audioCtx.createConstantSource();
      silentKeepAlive.offset.value = 0;
      silentKeepAlive.connect(dest);
      silentKeepAlive.start();
    }
    sourceNode = audioCtx.createBufferSource();
    sourceNode.buffer = audioBuffer;
    sourceNode.connect(dest);
    tracks.push(...dest.stream.getAudioTracks());
  }

  const combinedStream = new MediaStream(tracks);
  const videoBitsPerSecond = getVideoBitrate(resolution);

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond,
      ...(hasAudio ? { audioBitsPerSecond: 128_000 } : {}),
    });
  } catch {
    // Fallback if browser rejects explicit bitrate options
    recorder = new MediaRecorder(combinedStream, { mimeType });
  }

  return await new Promise<ExportVideoResult>((resolve, reject) => {
    const chunks: Blob[] = [];
    let intervalId: ReturnType<typeof setInterval> | null = null;
    let settled = false;
    let renderedFrames = 1;

    const cleanup = () => {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
      signal?.removeEventListener('abort', onAbort);
      try {
        sourceNode?.stop();
      } catch {
        // Ignore if already stopped
      }
      try {
        silentKeepAlive?.stop();
      } catch {
        // Ignore if already stopped
      }
      for (const track of combinedStream.getTracks()) {
        track.stop();
      }
      for (const track of canvasStream.getTracks()) {
        track.stop();
      }
      if (audioCtx) {
        void audioCtx.close().catch(() => undefined);
        audioCtx = null;
      }
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // Ignore
      }
      cleanup();
      reject(new DOMException('Video export cancelled.', 'AbortError'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    recorder.ondataavailable = (e: BlobEvent) => {
      if (e.data && e.data.size > 0) {
        chunks.push(e.data);
      }
    };

    recorder.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('MediaRecorder encountered an encoding error during WebM export.'));
    };

    recorder.onstop = async () => {
      if (settled) return;
      settled = true;
      cleanup();

      const rawBlob = new Blob(chunks, { type: mimeType });
      if (rawBlob.size === 0) {
        reject(new Error('Export produced an empty video stream.'));
        return;
      }

      const patchedBlob = await fixWebmDuration(rawBlob, Math.round(exportDuration * 1000));
      onProgress?.({
        elapsed: exportDuration,
        totalDuration: exportDuration,
        percent: 100,
        renderedFrames,
      });

      resolve({
        blob: patchedBlob,
        mimeType,
        codecLabel: describeWebmCodec(mimeType),
        width,
        height,
        fps: EXPORT_FPS,
        duration: exportDuration,
        sizeBytes: patchedBlob.size,
        hasAudio,
      });
    };

    const perfStart = performance.now();
    const audioStart = audioCtx ? audioCtx.currentTime : 0;

    recorder.start(200);
    renderer.renderFrame(canvas, timeline, 0, { hideProgressBar: true });
    pushCanvasFrame();
    if (sourceNode && audioCtx) {
      sourceNode.start(audioStart);
    }

    onProgress?.({
      elapsed: 0,
      totalDuration: exportDuration,
      percent: 0,
      renderedFrames: 1,
    });

    const frameIntervalMs = 1000 / EXPORT_FPS;
    intervalId = setInterval(() => {
      if (settled) return;
      if (signal?.aborted) {
        onAbort();
        return;
      }

      const wallElapsed = (performance.now() - perfStart) / 1000;
      const audioElapsed =
        audioCtx && audioCtx.state === 'running' ? audioCtx.currentTime - audioStart : 0;
      // Prefer AudioContext hardware clock when advancing; fall back to wall clock if OS audio sink is absent.
      const elapsed =
        audioElapsed > 0.01 || wallElapsed < 0.15 ? Math.max(0, audioElapsed || wallElapsed) : wallElapsed;

      const clampedTime = Math.min(elapsed, timeline.totalDuration);
      renderer.renderFrame(canvas, timeline, clampedTime, { hideProgressBar: true });
      pushCanvasFrame();
      renderedFrames++;

      const pct = Math.min(99, Math.round((elapsed / exportDuration) * 100));
      onProgress?.({
        elapsed: Math.min(elapsed, exportDuration),
        totalDuration: exportDuration,
        percent: pct,
        renderedFrames,
      });

      if (elapsed >= exportDuration) {
        if (intervalId !== null) {
          clearInterval(intervalId);
          intervalId = null;
        }
        try {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        } catch (err) {
          settled = true;
          cleanup();
          reject(err instanceof Error ? err : new Error('Failed to finalize WebM stream.'));
        }
      }
    }, frameIntervalMs);
  });
}
