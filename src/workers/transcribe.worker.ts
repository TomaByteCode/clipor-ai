import { pipeline, env } from '@huggingface/transformers';
import type { AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import type { TranscriptChunk } from '../types';

const MODEL_ID = 'onnx-community/whisper-tiny';

// Ensure models are fetched remotely and cached when Cache Storage is available.
env.allowLocalModels = false;
env.useBrowserCache = typeof self.caches !== 'undefined';

// GitHub Pages does not serve COOP/COEP headers; use single-threaded WASM unless isolated.
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads = self.crossOriginIsolated
    ? Math.min(4, navigator.hardwareConcurrency || 2)
    : 1;
}

export type WorkerRequest = {
  type: 'transcribe';
  audio: Float32Array;
};

export type WorkerResponse =
  | { type: 'status'; stage: 'loading' | 'transcribing'; message: string; device?: 'webgpu' | 'wasm' }
  | { type: 'download'; file: string; progress: number; loaded?: number; total?: number }
  | { type: 'transcribe-progress'; progress: number }
  | { type: 'complete'; text: string; chunks: TranscriptChunk[]; device: 'webgpu' | 'wasm' }
  | { type: 'error'; message: string };

let transcriber: AutomaticSpeechRecognitionPipeline | null = null;
let activeDevice: 'webgpu' | 'wasm' | null = null;

function post(msg: WorkerResponse): void {
  self.postMessage(msg);
}

async function detectDevice(): Promise<'webgpu' | 'wasm'> {
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (nav.gpu) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch {
    // WebGPU unavailable; fall back to WASM.
  }
  return 'wasm';
}

interface ProgressEventData {
  status?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

async function loadPipeline(device: 'webgpu' | 'wasm'): Promise<AutomaticSpeechRecognitionPipeline> {
  if (transcriber && activeDevice === device) {
    return transcriber;
  }

  post({
    type: 'status',
    stage: 'loading',
    device,
    message: `Loading Whisper Tiny (${device.toUpperCase()})…`,
  });

  const dtype =
    device === 'webgpu'
      ? { encoder_model: 'fp32' as const, decoder_model_merged: 'q4' as const }
      : ('q8' as const);

  const pipe = (await pipeline('automatic-speech-recognition', MODEL_ID, {
    device,
    dtype,
    progress_callback: (data: ProgressEventData) => {
      if (data.status === 'progress' && data.file) {
        post({
          type: 'download',
          file: data.file,
          progress: Math.round(data.progress ?? 0),
          loaded: data.loaded,
          total: data.total,
        });
      }
    },
  })) as AutomaticSpeechRecognitionPipeline;

  transcriber = pipe;
  activeDevice = device;
  return pipe;
}

function isNetworkError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return /failed to fetch|networkerror|enotfound|eai_again|load failed/i.test(raw);
}

function formatError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (isNetworkError(err)) {
    return (
      'Could not download Whisper Tiny model files. Check internet access and ensure ' +
      'huggingface.co and its file CDNs (*.hf.co, e.g. us.gcp.cdn.hf.co, cas-bridge.xethub.hf.co) are reachable.'
    );
  }
  return raw || 'Transcription failed.';
}

self.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
  event.preventDefault();
  post({ type: 'error', message: formatError(event.reason) });
});

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  if (event.data?.type !== 'transcribe') return;

  const { audio } = event.data;
  let device = await detectDevice();

  try {
    let pipe: AutomaticSpeechRecognitionPipeline;
    try {
      pipe = await loadPipeline(device);
    } catch (firstErr) {
      if (device === 'webgpu' && !isNetworkError(firstErr)) {
        // Automatic fallback to WASM only if WebGPU initialization fails (not on network errors).
        device = 'wasm';
        transcriber = null;
        activeDevice = null;
        pipe = await loadPipeline('wasm');
      } else {
        throw firstErr;
      }
    }

    post({
      type: 'status',
      stage: 'transcribing',
      device,
      message: `Transcribing audio on ${device.toUpperCase()}…`,
    });

    const durationSec = audio.length / 16000;
    let lastProgress = 0;

    const output = await pipe(audio, {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
      chunk_callback: (chunk: { timestamp?: [number, number | null] }) => {
        const end = chunk.timestamp?.[1] ?? chunk.timestamp?.[0] ?? 0;
        if (durationSec > 0 && typeof end === 'number') {
          const pct = Math.min(99, Math.max(lastProgress, Math.round((end / durationSec) * 100)));
          lastProgress = pct;
          post({ type: 'transcribe-progress', progress: pct });
        }
      },
    });

    interface RawChunk {
      text: string;
      timestamp?: [number, number | null];
    }
    const single = Array.isArray(output) ? output[0] : output;
    const rawChunks = (single.chunks ?? []) as RawChunk[];
    const chunks: TranscriptChunk[] = rawChunks
      .map((c: RawChunk) => ({
        text: c.text.trim(),
        start: typeof c.timestamp?.[0] === 'number' ? c.timestamp[0] : 0,
        end: typeof c.timestamp?.[1] === 'number' ? c.timestamp[1] : null,
      }))
      .filter((c: TranscriptChunk) => c.text.length > 0);

    post({
      type: 'complete',
      text: (single.text ?? '').trim(),
      chunks,
      device,
    });
  } catch (err) {
    post({
      type: 'error',
      message: formatError(err),
    });
  }
});
