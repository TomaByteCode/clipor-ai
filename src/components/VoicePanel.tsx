import { useRef } from 'react';
import { KOKORO_VOICES, MAX_TTS_SPEED, MIN_TTS_SPEED, getVoiceOption } from '../lib/tts';
import type { KokoroVoiceId } from '../lib/tts';
import { formatTime } from '../lib/time';
import type { TtsDevice } from '../workers/tts.worker';

export type TtsStage = 'idle' | 'loading' | 'synthesizing' | 'done' | 'error' | 'cancelled';

export interface TtsState {
  stage: TtsStage;
  message: string;
  progress: number | null;
  file: string | null;
  device: TtsDevice | null;
  audioUrl: string | null;
  duration: number | null;
  sampleRate: number | null;
  voiceUsed: KokoroVoiceId | null;
  speedUsed: number | null;
  error: string | null;
}

interface VoicePanelProps {
  script: string;
  voice: KokoroVoiceId;
  speed: number;
  targetDuration: number;
  hasScenes: boolean;
  state: TtsState;
  onVoiceChange: (voice: KokoroVoiceId) => void;
  onSpeedChange: (speed: number) => void;
  onGenerate: () => void;
  onCancel: () => void;
  onMeasuredDuration: (duration: number) => void;
  onFitStoryboardToAudio: () => void;
}

export function VoicePanel({
  script,
  voice,
  speed,
  targetDuration,
  hasScenes,
  state,
  onVoiceChange,
  onSpeedChange,
  onGenerate,
  onCancel,
  onMeasuredDuration,
  onFitStoryboardToAudio,
}: VoicePanelProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const busy = state.stage === 'loading' || state.stage === 'synthesizing';
  const hasScript = script.trim().length > 0;
  const activeVoice = getVoiceOption(state.voiceUsed ?? voice);

  const durationDiff =
    state.duration !== null ? Math.round((state.duration - targetDuration) * 10) / 10 : null;

  return (
    <section className="card card--wide" aria-label="Voice Narration">
      <div className="transcript__head">
        <h2>
          3. Voice Narration
          <span className="pill">Kokoro-82M</span>
          {state.device && (
            <span className="pill" data-testid="tts-device">
              {state.device.toUpperCase()}
            </span>
          )}
          {state.duration !== null && (
            <span className="muted" data-testid="tts-duration">
              {formatTime(state.duration)} ({state.duration.toFixed(2)}s)
            </span>
          )}
        </h2>

        <div className="generator-actions">
          {busy ? (
            <button
              type="button"
              className="btn btn--small btn--danger"
              onClick={onCancel}
              data-testid="tts-cancel"
            >
              Cancel
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--small btn--accent"
              disabled={!hasScript}
              onClick={onGenerate}
              data-testid="tts-generate"
            >
              {state.audioUrl ? 'Regenerate Narration' : 'Generate Narration Audio'}
            </button>
          )}
          {state.audioUrl && (
            <a
              className="btn btn--small tts-download"
              href={state.audioUrl}
              download={`clipor-narration-${state.voiceUsed ?? voice}.wav`}
              data-testid="tts-download"
            >
              ⬇ Download WAV
            </a>
          )}
          {state.duration !== null && hasScenes && !busy && (
            <button
              type="button"
              className="btn btn--small"
              onClick={onFitStoryboardToAudio}
              data-testid="tts-fit-scenes"
            >
              Fit storyboard to {state.duration.toFixed(1)}s audio
            </button>
          )}
        </div>
      </div>

      <div className="tts-controls">
        <div className="field tts-controls__field">
          <label htmlFor="tts-voice-select">Voice profile</label>
          <select
            id="tts-voice-select"
            className="select"
            value={voice}
            disabled={busy}
            onChange={(e) => onVoiceChange(e.target.value as KokoroVoiceId)}
            data-testid="tts-voice"
          >
            {KOKORO_VOICES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.accent} {v.gender} · {v.style})
              </option>
            ))}
          </select>
        </div>

        <div className="field tts-controls__field">
          <label htmlFor="tts-speed-range">
            Speaking speed <b data-testid="tts-speed-val">{speed.toFixed(1)}×</b>
          </label>
          <input
            id="tts-speed-range"
            type="range"
            min={MIN_TTS_SPEED}
            max={MAX_TTS_SPEED}
            step={0.1}
            value={speed}
            disabled={busy}
            onChange={(e) => onSpeedChange(Number(e.target.value))}
            data-testid="tts-speed"
          />
          <div className="tts-speed-presets" role="group" aria-label="Speed presets">
            {[0.8, 1.0, 1.2, 1.5].map((preset) => (
              <button
                key={preset}
                type="button"
                className={`btn btn--small${Math.abs(speed - preset) < 0.05 ? ' anim-ratio--on' : ''}`}
                disabled={busy}
                onClick={() => onSpeedChange(preset)}
              >
                {preset.toFixed(1)}×
              </button>
            ))}
          </div>
        </div>
      </div>

      {busy && (
        <div className="transcript__status" role="status" data-testid="tts-status">
          <div className="transcript__status-row">
            <span>{state.message}</span>
            {state.progress !== null && <b>{state.progress}%</b>}
          </div>
          {state.file && <div className="muted small">File: {state.file}</div>}
          <div className="progress-track">
            <div
              className={`progress-bar${state.progress === null ? ' progress-bar--indet' : ''}`}
              style={{ width: state.progress !== null ? `${state.progress}%` : '40%' }}
            />
          </div>
        </div>
      )}

      {state.stage === 'cancelled' && (
        <p className="muted small" role="status" data-testid="tts-cancelled">
          Voice synthesis cancelled.
        </p>
      )}

      {state.error && (
        <p className="transcript__error" role="alert" data-testid="tts-error">
          {state.error}
        </p>
      )}

      {state.audioUrl ? (
        <div className="tts-player" data-testid="tts-player">
          <audio
            ref={audioRef}
            className="tts-audio"
            controls
            preload="metadata"
            src={state.audioUrl}
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) {
                onMeasuredDuration(d);
              }
            }}
            data-testid="tts-audio"
          />
          <div className="tts-meta muted small">
            <span>
              Voice: <b>{activeVoice.name}</b> ({activeVoice.accent} {activeVoice.gender}) ·{' '}
              <b>{(state.speedUsed ?? speed).toFixed(1)}×</b> ·{' '}
              {state.sampleRate ?? 24000} Hz 16-bit PCM WAV
            </span>
            {durationDiff !== null && Math.abs(durationDiff) >= 1.5 && (
              <span className="warn" data-testid="tts-duration-hint">
                Narration is {Math.abs(durationDiff).toFixed(1)}s{' '}
                {durationDiff > 0 ? 'longer' : 'shorter'} than the {targetDuration}s target
                duration.
              </span>
            )}
          </div>
        </div>
      ) : (
        !busy && (
          <div className="empty">
            <p>No narration audio generated yet.</p>
            <p className="muted">
              {hasScript
                ? 'Click “Generate Narration Audio” to synthesize real speech locally with Kokoro-82M.'
                : 'Write or generate a script above first to synthesize narration audio.'}
            </p>
          </div>
        )
      )}
    </section>
  );
}
