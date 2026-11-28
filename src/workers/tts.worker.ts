import {
  AutoTokenizer,
  StyleTextToSpeech2Model,
  Tensor,
  env,
} from '@huggingface/transformers';
import type { PreTrainedTokenizer } from '@huggingface/transformers';
import {
  KOKORO_MODEL_ID,
  clampSpeed,
  concatWaveforms,
  getVoiceOption,
  splitNarrationSentences,
} from '../lib/tts';
import { kokoroPhonemize } from '../lib/phonemize';
import type { KokoroVoiceId } from '../lib/tts';
import { KOKORO_SAMPLE_RATE } from '../lib/wav';

env.allowLocalModels = false;
env.useBrowserCache = typeof self !== 'undefined' && typeof self.caches !== 'undefined';

// GitHub Pages does not send COOP/COEP headers; fall back to 1 WASM thread when not isolated.
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads =
    typeof self !== 'undefined' && self.crossOriginIsolated
      ? Math.min(4, navigator.hardwareConcurrency || 2)
      : 1;
}

export type TtsDevice = 'webgpu' | 'wasm';

export type TtsWorkerRequest =
  | {
      type: 'synthesize';
      jobId: number;
      text: string;
      voice: KokoroVoiceId;
      speed: number;
    }
  | {
      type: 'cancel';
      jobId: number;
    };

export type TtsWorkerResponse =
  | {
      type: 'status';
      jobId: number;
      stage: 'loading' | 'synthesizing';
      message: string;
      device?: TtsDevice;
    }
  | {
      type: 'download';
      jobId: number;
      file: string;
      progress: number;
    }
  | {
      type: 'progress';
      jobId: number;
      current: number;
      total: number;
      progress: number;
    }
  | {
      type: 'complete';
      jobId: number;
      samples: Float32Array;
      sampleRate: number;
      duration: number;
      device: TtsDevice;
    }
  | {
      type: 'cancelled';
      jobId: number;
    }
  | {
      type: 'error';
      jobId: number;
      message: string;
    };

let loadedModel: StyleTextToSpeech2Model | null = null;
let loadedTokenizer: PreTrainedTokenizer | null = null;
let activeDevice: TtsDevice | null = null;
const voiceCache = new Map<KokoroVoiceId, Float32Array>();
const cancelledJobs = new Set<number>();

function post(msg: TtsWorkerResponse, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    self.postMessage(msg, { transfer });
  } else {
    self.postMessage(msg);
  }
}

interface GpuAdapterLike {
  isFallbackAdapter?: boolean;
}

async function detectDevice(): Promise<TtsDevice> {
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<GpuAdapterLike | null> };
    };
    const adapter = nav.gpu ? await nav.gpu.requestAdapter() : null;
    if (adapter && !adapter.isFallbackAdapter) {
      return 'webgpu';
    }
  } catch {
    // Fall back to WASM (e.g. Firefox or unsupported GPU).
  }
  return 'wasm';
}

function isNetworkError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return /failed to fetch|networkerror|load failed|enotfound|eai_again|http \d{3}/i.test(raw);
}

function formatError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (isNetworkError(err)) {
    return (
      'Could not download Kokoro TTS model or voice files. Check your internet connection and ensure ' +
      'huggingface.co and its file CDNs (*.hf.co, e.g. us.gcp.cdn.hf.co, cas-bridge.xethub.hf.co) are reachable.'
    );
  }
  if (/memory|allocation|out of range/i.test(raw)) {
    return `Browser ran out of memory while running Kokoro TTS. Close unused tabs and try again. (${raw})`;
  }
  return raw || 'Voice synthesis failed.';
}

interface ProgressEventInfo {
  status?: string;
  file?: string;
  progress?: number;
}

async function ensureKokoroLoaded(
  device: TtsDevice,
  jobId: number,
): Promise<{ model: StyleTextToSpeech2Model; tokenizer: PreTrainedTokenizer }> {
  if (loadedModel && loadedTokenizer && activeDevice === device) {
    return { model: loadedModel, tokenizer: loadedTokenizer };
  }

  // Kokoro-82M recommends fp32 on WebGPU and q8 quantized (92 MB) on WASM.
  const dtype = device === 'webgpu' ? 'fp32' : 'q8';

  post({
    type: 'status',
    jobId,
    stage: 'loading',
    device,
    message: `Loading Kokoro-82M TTS (${device.toUpperCase()} · ${dtype})…`,
  });

  const onProgress = (info: ProgressEventInfo) => {
    if (info.status === 'progress' && info.file) {
      post({
        type: 'download',
        jobId,
        file: info.file,
        progress: Math.round(info.progress ?? 0),
      });
    }
  };

  const [model, tokenizer] = await Promise.all([
    StyleTextToSpeech2Model.from_pretrained(KOKORO_MODEL_ID, {
      device,
      dtype,
      progress_callback: onProgress,
    }),
    AutoTokenizer.from_pretrained(KOKORO_MODEL_ID, {
      progress_callback: onProgress,
    }),
  ]);

  loadedModel = model as StyleTextToSpeech2Model;
  loadedTokenizer = tokenizer;
  activeDevice = device;
  return { model: loadedModel, tokenizer: loadedTokenizer };
}

async function loadVoiceEmbedding(voice: KokoroVoiceId): Promise<Float32Array> {
  const existing = voiceCache.get(voice);
  if (existing) return existing;

  const url = `https://huggingface.co/${KOKORO_MODEL_ID}/resolve/main/voices/${voice}.bin`;
  let buffer: ArrayBuffer | null = null;
  let cache: Cache | null = null;

  if (typeof self !== 'undefined' && typeof self.caches !== 'undefined') {
    try {
      cache = await self.caches.open('clipor-kokoro-voices-v1');
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        buffer = await cached.arrayBuffer();
      }
    } catch {
      cache = null;
    }
  }

  if (!buffer) {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} while downloading voice profile "${voice}".`);
    }
    buffer = await res.arrayBuffer();
    if (cache) {
      try {
        await cache.put(
          url,
          new Response(buffer.slice(0), {
            headers: { 'Content-Type': 'application/octet-stream' },
          }),
        );
      } catch {
        // Ignore quota or private-browsing cache write errors.
      }
    }
  }

  const embedding = new Float32Array(buffer);
  if (embedding.length < 256) {
    throw new Error(`Invalid voice embedding data for "${voice}".`);
  }
  voiceCache.set(voice, embedding);
  return embedding;
}

async function synthesizeSentence(
  model: StyleTextToSpeech2Model,
  tokenizer: PreTrainedTokenizer,
  sentence: string,
  voice: KokoroVoiceId,
  voiceData: Float32Array,
  speed: number,
): Promise<Float32Array> {
  const voiceOpt = getVoiceOption(voice);
  const phonemes = await kokoroPhonemize(sentence, voiceOpt.lang);
  if (!phonemes) return new Float32Array(0);

  const { input_ids } = tokenizer(phonemes, { truncation: true });
  const dims = input_ids.dims;
  const seqLen = dims[dims.length - 1] ?? 0;
  if (seqLen <= 2) return new Float32Array(0);

  const maxSlots = Math.floor(voiceData.length / 256) - 1;
  const styleIdx = Math.min(Math.max(seqLen - 2, 0), Math.min(509, maxSlots)) * 256;
  const styleSlice = voiceData.slice(styleIdx, styleIdx + 256);

  const output = (await model({
    input_ids,
    style: new Tensor('float32', styleSlice, [1, 256]),
    speed: new Tensor('float32', [speed], [1]),
  })) as { waveform: Tensor };

  const raw = output.waveform.data;
  return raw instanceof Float32Array ? new Float32Array(raw) : Float32Array.from(raw as ArrayLike<number>);
}

let currentJobId = 0;

self.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
  event.preventDefault();
  post({
    type: 'error',
    jobId: currentJobId,
    message: formatError(event.reason),
  });
});

self.addEventListener('message', async (event: MessageEvent<TtsWorkerRequest>) => {
  const data = event.data;
  if (!data) return;

  if (data.type === 'cancel') {
    cancelledJobs.add(data.jobId);
    post({ type: 'cancelled', jobId: data.jobId });
    return;
  }

  if (data.type !== 'synthesize') return;

  const { jobId, text, voice } = data;
  const speed = clampSpeed(data.speed);
  currentJobId = jobId;

  const sentences = splitNarrationSentences(text);
  if (sentences.length === 0) {
    post({
      type: 'error',
      jobId,
      message: 'Enter or generate a narration script before synthesizing audio.',
    });
    return;
  }

  try {
    let device = await detectDevice();
    let loaded: { model: StyleTextToSpeech2Model; tokenizer: PreTrainedTokenizer };

    try {
      loaded = await ensureKokoroLoaded(device, jobId);
    } catch (err) {
      if (device !== 'webgpu' || isNetworkError(err)) throw err;
      device = 'wasm';
      loadedModel = null;
      loadedTokenizer = null;
      activeDevice = null;
      loaded = await ensureKokoroLoaded('wasm', jobId);
    }

    if (cancelledJobs.has(jobId)) {
      cancelledJobs.delete(jobId);
      return;
    }

    const voiceData = await loadVoiceEmbedding(voice);
    const chunks: Float32Array[] = [];

    for (let i = 0; i < sentences.length; i++) {
      if (cancelledJobs.has(jobId)) {
        cancelledJobs.delete(jobId);
        return;
      }

      post({
        type: 'status',
        jobId,
        stage: 'synthesizing',
        device,
        message:
          sentences.length > 1
            ? `Synthesizing speech (${i + 1} / ${sentences.length})…`
            : 'Synthesizing speech…',
      });
      post({
        type: 'progress',
        jobId,
        current: i,
        total: sentences.length,
        progress: Math.round((i / sentences.length) * 100),
      });

      let wavChunk: Float32Array;
      try {
        wavChunk = await synthesizeSentence(
          loaded.model,
          loaded.tokenizer,
          sentences[i],
          voice,
          voiceData,
          speed,
        );
      } catch (inferErr) {
        if (device === 'webgpu' && !isNetworkError(inferErr)) {
          // Fallback to WASM q8 if WebGPU kernel execution fails on this browser/GPU.
          device = 'wasm';
          loadedModel = null;
          loadedTokenizer = null;
          activeDevice = null;
          loaded = await ensureKokoroLoaded('wasm', jobId);
          wavChunk = await synthesizeSentence(
            loaded.model,
            loaded.tokenizer,
            sentences[i],
            voice,
            voiceData,
            speed,
          );
        } else {
          throw inferErr;
        }
      }

      chunks.push(wavChunk);
    }

    if (cancelledJobs.has(jobId)) {
      cancelledJobs.delete(jobId);
      return;
    }

    const { samples, sampleRate, duration } = concatWaveforms(chunks, KOKORO_SAMPLE_RATE);
    if (samples.length === 0 || duration <= 0) {
      throw new Error('Kokoro TTS produced empty audio. Check that the script contains spoken words.');
    }

    post(
      {
        type: 'complete',
        jobId,
        samples,
        sampleRate,
        duration,
        device,
      },
      [samples.buffer],
    );
  } catch (err) {
    if (cancelledJobs.has(jobId)) {
      cancelledJobs.delete(jobId);
      return;
    }
    post({
      type: 'error',
      jobId,
      message: formatError(err),
    });
  }
});
