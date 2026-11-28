import { useEffect, useRef, useState } from 'react';
import { AnimationPreview } from './AnimationPreview';
import { VideoExportPanel } from './VideoExportPanel';
import { VoicePanel } from './VoicePanel';
import type { TtsState } from './VoicePanel';
import type { Ratio } from '../types';
import type {
  StoryboardWorkerRequest,
  StoryboardWorkerResponse,
} from '../workers/storyboard.worker';
import type { TtsWorkerRequest, TtsWorkerResponse } from '../workers/tts.worker';
import type { StoryboardScene, VideoStyle } from '../lib/storyboard';
import {
  buildFallbackStoryboard,
  countWords,
  fitDurations,
  scriptLengthWarning,
  targetWordCount,
} from '../lib/storyboard';
import {
  DEFAULT_VOICE_ID,
  KOKORO_VOICES,
  MAX_TTS_SPEED,
  MIN_TTS_SPEED,
  clampSpeed,
} from '../lib/tts';
import type { KokoroVoiceId } from '../lib/tts';
import { encodeWavBlob } from '../lib/wav';

const STYLES: { value: VideoStyle; label: string; hint: string }[] = [
  { value: '2D', label: '2D', hint: 'Flat illustration & motion graphics' },
  { value: '3D', label: '3D', hint: 'Depth, lighting & 3D scenes' },
];

const DURATIONS = [15, 30, 45, 60] as const;

type Stage = 'idle' | 'loading' | 'script' | 'storyboard' | 'done' | 'error' | 'cancelled';

interface GenState {
  stage: Stage;
  message: string;
  progress: number | null;
  file: string | null;
  device: 'webgpu' | 'wasm' | null;
  streamText: string;
  error: string | null;
}

const IDLE: GenState = {
  stage: 'idle',
  message: '',
  progress: null,
  file: null,
  device: null,
  streamText: '',
  error: null,
};

const INITIAL_TTS: TtsState = {
  stage: 'idle',
  message: '',
  progress: null,
  file: null,
  device: null,
  audioUrl: null,
  duration: null,
  sampleRate: null,
  voiceUsed: null,
  speedUsed: null,
  error: null,
};

function emptyScene(seconds: number): StoryboardScene {
  return { description: '', duration: seconds, objects: [], animation: '', caption: '' };
}

export function VideoGenerator() {
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState<VideoStyle>('2D');
  const [duration, setDuration] = useState<number>(15);
  const [voice, setVoice] = useState<KokoroVoiceId>(DEFAULT_VOICE_ID);
  const [speed, setSpeed] = useState<number>(1.0);
  const [captions, setCaptions] = useState(true);
  const [previewRatio, setPreviewRatio] = useState<Ratio>('9:16');

  const [gen, setGen] = useState<GenState>(IDLE);
  const [script, setScript] = useState('');
  const [scenes, setScenes] = useState<StoryboardScene[]>([]);
  const [adjusted, setAdjusted] = useState(false);
  const [storySource, setStorySource] = useState<'ai' | 'fallback' | 'manual' | null>(null);
  const [tts, setTts] = useState<TtsState>(INITIAL_TTS);

  const workerRef = useRef<Worker | null>(null);
  const ttsWorkerRef = useRef<Worker | null>(null);
  const ttsJobIdRef = useRef(0);
  const audioUrlRef = useRef<string | null>(null);

  const busy = gen.stage === 'loading' || gen.stage === 'script' || gen.stage === 'storyboard';
  const ttsBusy = tts.stage === 'loading' || tts.stage === 'synthesizing';
  const lengthWarning = scriptLengthWarning(script, duration);
  const total = scenes.reduce((s, c) => s + (Number.isFinite(c.duration) ? c.duration : 0), 0);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
      ttsWorkerRef.current?.terminate();
      ttsWorkerRef.current = null;
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
    };
  }, []);

  const replaceAudioUrl = (nextUrl: string | null) => {
    if (audioUrlRef.current && audioUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(audioUrlRef.current);
    }
    audioUrlRef.current = nextUrl;
  };

  const getWorker = (): Worker => {
    if (workerRef.current) return workerRef.current;
    const w = new Worker(new URL('../workers/storyboard.worker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (e: MessageEvent<StoryboardWorkerResponse>) => {
      const msg = e.data;
      switch (msg.type) {
        case 'status':
          setGen((p) => ({
            ...p,
            stage: msg.stage,
            message: msg.message,
            device: msg.device ?? p.device,
            progress: msg.stage === 'loading' ? p.progress : 0,
            file: msg.stage === 'loading' ? p.file : null,
            streamText: msg.stage === 'loading' ? p.streamText : '',
          }));
          break;
        case 'download':
          setGen((p) => ({
            ...p,
            stage: 'loading',
            message: 'Downloading model (cached for next time)…',
            file: msg.file,
            progress: msg.progress,
          }));
          break;
        case 'token':
          setGen((p) => ({ ...p, progress: msg.progress, streamText: msg.text }));
          break;
        case 'script':
          setScript(msg.script);
          break;
        case 'complete':
          setScript(msg.script);
          setScenes(msg.scenes);
          setAdjusted(msg.adjusted);
          setStorySource(msg.source);
          setGen({ ...IDLE, stage: 'done', device: msg.device });
          break;
        case 'error':
          if (msg.script) setScript(msg.script);
          setGen((p) => ({ ...IDLE, stage: 'error', device: p.device, error: msg.message }));
          break;
      }
    };
    w.onerror = (e) => {
      const detail =
        e.message ||
        (e.filename
          ? `Worker script error in ${e.filename}:${e.lineno}:${e.colno}`
          : 'Worker failed to load or execute (check browser console for details).');
      setGen({ ...IDLE, stage: 'error', error: detail });
      workerRef.current?.terminate();
      workerRef.current = null;
    };
    workerRef.current = w;
    return w;
  };

  const getTtsWorker = (): Worker => {
    if (ttsWorkerRef.current) return ttsWorkerRef.current;
    const w = new Worker(new URL('../workers/tts.worker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (e: MessageEvent<TtsWorkerResponse>) => {
      const msg = e.data;
      if (msg.jobId !== ttsJobIdRef.current) return;

      switch (msg.type) {
        case 'status':
          setTts((p) => ({
            ...p,
            stage: msg.stage,
            message: msg.message,
            device: msg.device ?? p.device,
            progress: msg.stage === 'synthesizing' ? 0 : p.progress,
            file: msg.stage === 'synthesizing' ? null : p.file,
            error: null,
          }));
          break;
        case 'download':
          setTts((p) => ({
            ...p,
            stage: 'loading',
            message: 'Downloading Kokoro-82M voice model (cached after first download)…',
            file: msg.file,
            progress: msg.progress,
          }));
          break;
        case 'progress':
          setTts((p) => ({
            ...p,
            stage: 'synthesizing',
            progress: msg.progress,
          }));
          break;
        case 'complete': {
          const wavBlob = encodeWavBlob(msg.samples, msg.sampleRate);
          const url = URL.createObjectURL(wavBlob);
          replaceAudioUrl(url);
          setTts((p) => ({
            ...p,
            stage: 'done',
            message: 'Narration audio ready.',
            progress: 100,
            file: null,
            device: msg.device,
            audioUrl: url,
            duration: msg.duration,
            sampleRate: msg.sampleRate,
            error: null,
          }));
          break;
        }
        case 'cancelled':
          setTts((p) => ({
            ...p,
            stage: 'cancelled',
            message: '',
            progress: null,
            file: null,
            error: null,
          }));
          break;
        case 'error':
          setTts((p) => ({
            ...p,
            stage: 'error',
            message: '',
            progress: null,
            file: null,
            error: msg.message,
          }));
          break;
      }
    };
    w.onerror = (e) => {
      const detail =
        e.message ||
        (e.filename
          ? `TTS worker error in ${e.filename}:${e.lineno}:${e.colno}`
          : 'Voice worker failed to load or execute (check browser console for details).');
      setTts((p) => ({
        ...p,
        stage: 'error',
        message: '',
        progress: null,
        file: null,
        error: detail,
      }));
      ttsWorkerRef.current?.terminate();
      ttsWorkerRef.current = null;
    };
    ttsWorkerRef.current = w;
    return w;
  };

  const startTts = () => {
    const trimmed = script.trim();
    if (!trimmed) return;
    const jobId = ++ttsJobIdRef.current;
    const clamped = clampSpeed(speed);

    setTts((prev) => ({
      ...prev,
      stage: 'loading',
      message: 'Starting Kokoro-82M voice engine…',
      progress: null,
      file: null,
      voiceUsed: voice,
      speedUsed: clamped,
      error: null,
    }));

    const req: TtsWorkerRequest = {
      type: 'synthesize',
      jobId,
      text: trimmed,
      voice,
      speed: clamped,
    };
    getTtsWorker().postMessage(req);
  };

  const cancelTts = () => {
    const activeJob = ttsJobIdRef.current;
    ttsJobIdRef.current++;
    if (tts.stage === 'loading') {
      // Terminate worker to abort in-flight model downloads immediately.
      ttsWorkerRef.current?.terminate();
      ttsWorkerRef.current = null;
    } else if (ttsWorkerRef.current) {
      const cancelMsg: TtsWorkerRequest = { type: 'cancel', jobId: activeJob };
      ttsWorkerRef.current.postMessage(cancelMsg);
    }
    setTts((prev) => ({
      ...prev,
      stage: 'cancelled',
      message: '',
      progress: null,
      file: null,
      error: null,
    }));
  };

  const fitStoryboardToAudio = () => {
    if (tts.duration === null || scenes.length === 0) return;
    const target = Math.max(1, Math.round(tts.duration * 2) / 2);
    const fitted = fitDurations(scenes, target);
    setScenes(fitted.scenes);
    setAdjusted(true);
  };

  const start = (fromScript: boolean) => {
    if (!prompt.trim() && !fromScript) return;
    if (fromScript && !script.trim()) return;
    if (!fromScript) setScript('');
    setScenes([]);
    setAdjusted(false);
    setStorySource(null);
    setGen({ ...IDLE, stage: 'loading', message: 'Starting language model worker…' });
    const msg: StoryboardWorkerRequest = {
      type: 'generate',
      request: { prompt: prompt.trim() || script.trim().slice(0, 200), style, duration, captions },
      script: fromScript ? script : undefined,
    };
    getWorker().postMessage(msg);
  };

  const cancel = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    setGen((p) => ({ ...IDLE, stage: 'cancelled', device: p.device }));
  };

  const updateScene = (i: number, patch: Partial<StoryboardScene>) => {
    setScenes((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  };
  const removeScene = (i: number) => setScenes((prev) => prev.filter((_, idx) => idx !== i));
  const addScene = () => {
    if (!scenes.length) setStorySource('manual');
    setScenes((prev) => [...prev, emptyScene(Math.max(1, Math.round(duration - total)) || 5)]);
  };

  const makeFallback = () => {
    if (!script.trim()) return;
    setScenes(buildFallbackStoryboard(script, { prompt, style, duration, captions }));
    setStorySource('fallback');
    setAdjusted(false);
    setGen((p) => ({ ...IDLE, stage: 'done', device: p.device }));
  };

  return (
    <main className="grid generator-grid" aria-label="AI Video Generator">
      <div className="banner card--wide" role="note">
        <strong>Script, storyboard, Kokoro-82M voice, 2D animation &amp; WebM video export</strong>{' '}
        run 100% locally in your browser. 3D scene rendering is not implemented yet. AI narration
        can contain errors; review it before publishing.
      </div>

      <section className="card">
        <h2>1. Prompt &amp; Settings</h2>

        <div className="field">
          <label htmlFor="gen-prompt">Prompt</label>
          <textarea
            id="gen-prompt"
            className="textarea"
            rows={5}
            placeholder="Describe the topic or story for your video..."
            value={prompt}
            disabled={busy}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </div>

        <fieldset className="field" disabled={busy}>
          <legend>Video style</legend>
          <div className="ratios ratios--2col">
            {STYLES.map((s) => (
              <label key={s.value} className={`ratio${style === s.value ? ' ratio--on' : ''}`}>
                <input
                  type="radio"
                  name="gen-style"
                  value={s.value}
                  checked={style === s.value}
                  onChange={() => setStyle(s.value)}
                />
                <span className="ratio__label">{s.label}</span>
                <span className="muted">{s.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="field" disabled={busy}>
          <legend>Duration</legend>
          <div className="seg" role="radiogroup" aria-label="Video duration">
            {DURATIONS.map((d) => (
              <button
                key={d}
                type="button"
                className={`seg__btn${duration === d ? ' seg__btn--on' : ''}`}
                aria-pressed={duration === d}
                onClick={() => setDuration(d)}
              >
                {d}s
              </button>
            ))}
          </div>
        </fieldset>

        <div className="field">
          <label htmlFor="gen-voice">Voice (Kokoro-82M)</label>
          <select
            id="gen-voice"
            className="select"
            value={voice}
            disabled={ttsBusy}
            onChange={(e) => setVoice(e.target.value as KokoroVoiceId)}
          >
            {KOKORO_VOICES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.accent} {v.gender} · {v.style})
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="gen-speed">
            Speaking speed <b>{speed.toFixed(1)}×</b>
          </label>
          <input
            id="gen-speed"
            type="range"
            min={MIN_TTS_SPEED}
            max={MAX_TTS_SPEED}
            step={0.1}
            value={speed}
            disabled={ttsBusy}
            onChange={(e) => setSpeed(Number(e.target.value))}
          />
        </div>

        <div className="field">
          <label className="toggle" htmlFor="gen-captions">
            <input
              id="gen-captions"
              type="checkbox"
              checked={captions}
              disabled={busy}
              onChange={(e) => setCaptions(e.target.checked)}
            />
            <span>Include captions</span>
          </label>
        </div>

        {busy ? (
          <button type="button" className="btn btn--ghost btn--block" onClick={cancel}>
            Cancel
          </button>
        ) : (
          <button
            type="button"
            className="btn btn--primary"
            disabled={!prompt.trim()}
            onClick={() => start(false)}
          >
            Generate Script &amp; Storyboard
          </button>
        )}
        {!prompt.trim() && !busy && <p className="muted small">Enter a prompt to enable.</p>}

        <button
          type="button"
          className="btn btn--ghost btn--block gen-video-btn"
          disabled={scenes.length === 0}
          onClick={() =>
            document.getElementById('video-export-panel')?.scrollIntoView({ behavior: 'smooth' })
          }
        >
          Export WebM Video ↓
        </button>
      </section>

      <aside className="card">
        <h2>
          2. Script
          {gen.device && (
            <span className="pill" data-testid="gen-device">
              {gen.device.toUpperCase()}
            </span>
          )}
        </h2>

        {busy && (
          <div className="transcript__status" role="status" data-testid="gen-status">
            <div className="transcript__status-row">
              <span>{gen.message}</span>
              {gen.progress !== null && <b>{gen.progress}%</b>}
            </div>
            {gen.file && <div className="muted small">File: {gen.file}</div>}
            <div className="progress-track">
              <div
                className={`progress-bar${gen.progress === null ? ' progress-bar--indet' : ''}`}
                style={{ width: gen.progress !== null ? `${gen.progress}%` : '40%' }}
              />
            </div>
            {gen.streamText && <pre className="stream">{gen.streamText}</pre>}
          </div>
        )}

        {gen.stage === 'cancelled' && (
          <p className="muted small" role="status" data-testid="gen-cancelled">
            Generation cancelled.
          </p>
        )}
        {gen.error && (
          <p className="transcript__error" role="alert" data-testid="gen-error">
            {gen.error}
          </p>
        )}

        <div className="field">
          <label htmlFor="gen-script">
            Narration script{' '}
            {script && (
              <span className="muted">
                · {countWords(script)} / ~{targetWordCount(duration)} words
              </span>
            )}
          </label>
          <textarea
            id="gen-script"
            className="textarea"
            rows={8}
            placeholder="The generated narration appears here. You can edit it or write your own."
            value={script}
            disabled={busy}
            onChange={(e) => setScript(e.target.value)}
          />
        </div>
        {lengthWarning && <p className="warn small" role="status">{lengthWarning}</p>}
        <div className="generator-actions">
          <button
            type="button"
            className="btn btn--small"
            disabled={busy || !script.trim()}
            onClick={() => start(true)}
          >
            Regenerate AI storyboard
          </button>
          <button
            type="button"
            className="btn btn--small"
            disabled={busy || !script.trim()}
            onClick={makeFallback}
          >
            Create basic storyboard (no AI)
          </button>
          <button
            type="button"
            className="btn btn--small btn--accent"
            disabled={ttsBusy || !script.trim()}
            onClick={startTts}
          >
            Generate voice audio
          </button>
        </div>
      </aside>

      <VoicePanel
        script={script}
        voice={voice}
        speed={speed}
        targetDuration={duration}
        hasScenes={scenes.length > 0}
        state={tts}
        onVoiceChange={setVoice}
        onSpeedChange={setSpeed}
        onGenerate={startTts}
        onCancel={cancelTts}
        onMeasuredDuration={(measured) =>
          setTts((p) => (p.duration === null ? { ...p, duration: measured } : p))
        }
        onFitStoryboardToAudio={fitStoryboardToAudio}
      />

      <section className="card card--wide">
        <div className="transcript__head">
          <h2>
            4. Storyboard
            {scenes.length > 0 && (
              <span className="muted" data-testid="sb-total">
                {scenes.length} scenes · {Math.round(total * 10) / 10}s / {duration}s
              </span>
            )}
          </h2>
          <button type="button" className="btn btn--small" disabled={busy} onClick={addScene}>
            + Add scene
          </button>
        </div>
        {storySource === 'fallback' && scenes.length > 0 && (
          <p className="warn small" role="status" data-testid="sb-fallback">
            Basic storyboard (no AI): narration split into editable timed scenes. Add visual
            objects and animation yourself. This is not a generated video.
          </p>
        )}
        {storySource === 'ai' && scenes.length > 0 && (
          <p className="muted small">AI storyboard draft — review and edit before rendering.</p>
        )}
        {adjusted && (
          <p className="muted small" data-testid="sb-adjusted">
            Scene durations were scaled to fit {Math.round(total * 10) / 10}s.
          </p>
        )}

        {scenes.length === 0 ? (
          <div className="empty">
            <p>No storyboard yet.</p>
            <p className="muted">
              Generate one from your prompt, or add scenes manually.
            </p>
          </div>
        ) : (
          <ol className="scenes" data-testid="sb-list">
            {scenes.map((s, i) => (
              <li key={i} className="scene">
                <div className="scene__head">
                  <b>Scene {i + 1}</b>
                  <label className="scene__dur">
                    <input
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={s.duration}
                      aria-label={`Scene ${i + 1} duration (seconds)`}
                      onChange={(e) => updateScene(i, { duration: Number(e.target.value) })}
                    />
                    <span className="muted">s</span>
                  </label>
                  <button
                    type="button"
                    className="btn btn--small btn--danger"
                    onClick={() => removeScene(i)}
                  >
                    Remove
                  </button>
                </div>
                <label className="scene__field">
                  <span className="muted">Description</span>
                  <textarea
                    className="textarea textarea--sm"
                    rows={2}
                    value={s.description}
                    onChange={(e) => updateScene(i, { description: e.target.value })}
                  />
                </label>
                <div className="scene__row">
                  <label className="scene__field">
                    <span className="muted">Visual objects (comma separated)</span>
                    <input
                      className="select"
                      value={s.objects.join(', ')}
                      onChange={(e) =>
                        updateScene(i, {
                          objects: e.target.value.split(',').map((x) => x.trimStart()),
                        })
                      }
                      onBlur={(e) =>
                        updateScene(i, {
                          objects: e.target.value
                            .split(',')
                            .map((x) => x.trim())
                            .filter(Boolean),
                        })
                      }
                    />
                  </label>
                  <label className="scene__field">
                    <span className="muted">Animation</span>
                    <input
                      className="select"
                      value={s.animation}
                      onChange={(e) => updateScene(i, { animation: e.target.value })}
                    />
                  </label>
                </div>
                {captions && (
                  <label className="scene__field">
                    <span className="muted">Caption</span>
                    <input
                      className="select"
                      value={s.caption}
                      onChange={(e) => updateScene(i, { caption: e.target.value })}
                    />
                  </label>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <AnimationPreview
        scenes={scenes}
        captions={captions}
        style={style}
        audioUrl={tts.audioUrl}
        ratio={previewRatio}
        onRatioChange={setPreviewRatio}
      />

      <VideoExportPanel
        scenes={scenes}
        captions={captions}
        ratio={previewRatio}
        onRatioChange={setPreviewRatio}
        audioUrl={tts.audioUrl}
        audioDuration={tts.duration}
      />
    </main>
  );
}
