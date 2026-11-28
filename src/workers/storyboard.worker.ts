import { pipeline, env, TextStreamer } from '@huggingface/transformers';
import {
  buildScriptMessages,
  buildRevisionMessages,
  buildFallbackStoryboard,
  scriptLengthWarning,
  scriptLengthDistance,
  targetSceneCount,
  buildStoryboardMessages,
  cleanScript,
  fitDurations,
  parseStoryboard,
  scriptTokenBudget,
  storyboardTokenBudget,
} from '../lib/storyboard';
import type { ChatMessage, StoryboardRequest, StoryboardScene } from '../lib/storyboard';

/** Qwen2.5-0.5B-Instruct ONNX export, published for Transformers.js (Apache-2.0). */
export const LLM_MODEL_ID = 'onnx-community/Qwen2.5-0.5B-Instruct';

env.allowLocalModels = false;
env.useBrowserCache = typeof self.caches !== 'undefined';

// GitHub Pages cannot send COOP/COEP headers, so multi-threaded WASM is usually unavailable.
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads = self.crossOriginIsolated
    ? Math.min(4, navigator.hardwareConcurrency || 2)
    : 1;
}

type Device = 'webgpu' | 'wasm';

export type StoryboardWorkerRequest = {
  type: 'generate';
  request: StoryboardRequest;
  /** When provided, skip script writing and only build a storyboard from it. */
  script?: string;
};

export type StoryboardWorkerResponse =
  | { type: 'status'; stage: 'loading' | 'script' | 'storyboard'; message: string; device?: Device }
  | { type: 'download'; file: string; progress: number }
  | { type: 'token'; stage: 'script' | 'storyboard'; progress: number; text: string }
  | { type: 'script'; script: string }
  | {
      type: 'complete';
      script: string;
      scenes: StoryboardScene[];
      adjusted: boolean;
      source: 'ai' | 'fallback';
      device: Device;
    }
  | { type: 'error'; message: string; script?: string };

interface GeneratedChat {
  generated_text: ChatMessage[] | string;
}

type Generator = ((
  messages: ChatMessage[],
  options: Record<string, unknown>,
) => Promise<GeneratedChat[]>) & {
  tokenizer: ConstructorParameters<typeof TextStreamer>[0];
};

let generator: Generator | null = null;
let activeDevice: Device | null = null;

function post(msg: StoryboardWorkerResponse): void {
  self.postMessage(msg);
}

interface GpuAdapterLike {
  features: { has: (name: string) => boolean };
}

async function detectDevice(): Promise<{ device: Device; fp16: boolean }> {
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<GpuAdapterLike | null> };
    };
    const adapter = nav.gpu ? await nav.gpu.requestAdapter() : null;
    if (adapter) return { device: 'webgpu', fp16: adapter.features.has('shader-f16') };
  } catch {
    // Fall through to WASM.
  }
  return { device: 'wasm', fp16: false };
}

interface ProgressInfo {
  status?: string;
  file?: string;
  progress?: number;
}

async function loadGenerator(device: Device, fp16: boolean): Promise<Generator> {
  if (generator && activeDevice === device) return generator;
  post({
    type: 'status',
    stage: 'loading',
    device,
    message: `Loading Qwen2.5-0.5B-Instruct (${device.toUpperCase()})…`,
  });
  // WebGPU: 4-bit weights (fp16 activations when supported). WASM: 8-bit quantized.
  const dtype = device === 'webgpu' ? (fp16 ? 'q4f16' : 'q4') : 'q8';
  const create = pipeline as unknown as (
    task: string,
    model: string,
    options: Record<string, unknown>,
  ) => Promise<Generator>;
  const gen = await create('text-generation', LLM_MODEL_ID, {
    device,
    dtype,
    progress_callback: (p: ProgressInfo) => {
      if (p.status === 'progress' && p.file) {
        post({ type: 'download', file: p.file, progress: Math.round(p.progress ?? 0) });
      }
    },
  });
  generator = gen;
  activeDevice = device;
  return gen;
}

async function run(
  gen: Generator,
  messages: ChatMessage[],
  maxTokens: number,
  stage: 'script' | 'storyboard',
): Promise<string> {
  let tokens = 0;
  let text = '';
  const streamer = new TextStreamer(gen.tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (chunk: string) => {
      text += chunk;
    },
    token_callback_function: () => {
      tokens += 1;
      if (tokens % 4 === 0) {
        post({
          type: 'token',
          stage,
          progress: Math.min(99, Math.round((tokens / maxTokens) * 100)),
          text,
        });
      }
    },
  });
  const out = await gen(messages, {
    max_new_tokens: maxTokens,
    do_sample: false,
    repetition_penalty: 1.1,
    streamer,
  });
  const generated = out[0]?.generated_text;
  if (Array.isArray(generated)) {
    const last = generated[generated.length - 1];
    return last?.role === 'assistant' ? last.content : text;
  }
  return typeof generated === 'string' ? generated : text;
}

function isNetworkError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return /failed to fetch|networkerror|load failed|enotfound|eai_again/i.test(raw);
}

function formatError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (isNetworkError(err)) {
    return (
      'Could not download the language model. Check your connection and make sure ' +
      'huggingface.co and its file CDNs (*.hf.co, e.g. us.gcp.cdn.hf.co, cas-bridge.xethub.hf.co) are reachable.'
    );
  }
  if (/memory|allocation|out of range/i.test(raw)) {
    return `The device ran out of memory while running the model. Close other tabs and try again. (${raw})`;
  }
  return raw || 'Storyboard generation failed.';
}

self.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
  event.preventDefault();
  post({ type: 'error', message: formatError(event.reason) });
});

self.addEventListener('message', async (event: MessageEvent<StoryboardWorkerRequest>) => {
  if (event.data?.type !== 'generate') return;
  const { request } = event.data;
  let script = event.data.script?.trim() ?? '';

  try {
    let { device, fp16 } = await detectDevice();
    let gen: Generator;
    try {
      gen = await loadGenerator(device, fp16);
    } catch (err) {
      if (device !== 'webgpu' || isNetworkError(err)) throw err;
      device = 'wasm';
      fp16 = false;
      generator = null;
      activeDevice = null;
      gen = await loadGenerator(device, fp16);
    }

    if (!script) {
      post({ type: 'status', stage: 'script', device, message: 'Step 1/2 · Writing narration script…' });
      script = cleanScript(
        await run(gen, buildScriptMessages(request), scriptTokenBudget(request.duration), 'script'),
      );
      if (!script) throw new Error('The model returned an empty script. Try rephrasing your prompt.');
      // One bounded revision attempt; keep the version closest to the requested length.
      if (scriptLengthWarning(script, request.duration)) {
        post({ type: 'status', stage: 'script', device, message: 'Refining narration length (one attempt)…' });
        try {
          const revised = cleanScript(await run(gen, buildRevisionMessages(request, script), scriptTokenBudget(request.duration), 'script'));
          if (revised && scriptLengthDistance(revised, request.duration) < scriptLengthDistance(script, request.duration)) script = revised;
        } catch {
          // A usable original draft should not be lost if the optional revision fails.
        }
      }
      post({ type: 'script', script });
    }

    post({ type: 'status', stage: 'storyboard', device, message: 'Step 2/2 · Building storyboard…' });
    const raw = await run(
      gen,
      buildStoryboardMessages(request, script),
      storyboardTokenBudget(request.duration),
      'storyboard',
    );
    const parsed = parseStoryboard(raw);
    if (!parsed || parsed.length !== targetSceneCount(request.duration)) {
      post({
        type: 'complete',
        script,
        scenes: buildFallbackStoryboard(script, request),
        adjusted: true,
        source: 'fallback',
        device,
      });
      return;
    }
    const fitted = fitDurations(parsed.map(scene => ({ ...scene, duration: 0, caption: request.captions ? scene.caption : '' })), request.duration);
    post({ type: 'complete', script, scenes: fitted.scenes, adjusted: fitted.adjusted, source: 'ai', device });
  } catch (err) {
    post({ type: 'error', message: formatError(err), script: script || undefined });
  }
});
