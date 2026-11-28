import { formatTime } from '../lib/time';
import type { TranscriptResult } from '../types';

export type TranscribeStage =
  | 'idle'
  | 'extracting'
  | 'loading'
  | 'transcribing'
  | 'done'
  | 'error'
  | 'cancelled';

export interface TranscribeState {
  stage: TranscribeStage;
  message: string;
  progress: number | null;
  downloadFile: string | null;
  device: 'webgpu' | 'wasm' | null;
  result: TranscriptResult | null;
  error: string | null;
}

interface TranscriptPanelProps {
  hasVideo: boolean;
  currentTime: number;
  state: TranscribeState;
  onStart: () => void;
  onCancel: () => void;
  onSeek: (t: number) => void;
}

export function TranscriptPanel({
  hasVideo,
  currentTime,
  state,
  onStart,
  onCancel,
  onSeek,
}: TranscriptPanelProps) {
  const busy =
    state.stage === 'extracting' ||
    state.stage === 'loading' ||
    state.stage === 'transcribing';

  return (
    <section className="card card--wide">
      <div className="transcript__head">
        <h2>
          4. Transcript
          {state.device && (
            <span className="pill" data-testid="transcript-device">
              {state.device.toUpperCase()}
            </span>
          )}
        </h2>
        <div className="transcript__actions">
          {busy ? (
            <button
              type="button"
              className="btn btn--small btn--danger"
              onClick={onCancel}
            >
              Cancel
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--small"
              disabled={!hasVideo}
              onClick={onStart}
            >
              {state.result ? 'Re-transcribe' : 'Transcribe audio'}
            </button>
          )}
        </div>
      </div>

      {busy && (
        <div className="transcript__status" role="status" data-testid="transcript-status">
          <div className="transcript__status-row">
            <span>{state.message}</span>
            {state.progress !== null && <b>{state.progress}%</b>}
          </div>
          {state.downloadFile && (
            <div className="muted small">File: {state.downloadFile}</div>
          )}
          <div className="progress-track">
            <div
              className={`progress-bar${state.progress === null ? ' progress-bar--indet' : ''}`}
              style={{ width: state.progress !== null ? `${state.progress}%` : '40%' }}
            />
          </div>
        </div>
      )}

      {state.stage === 'cancelled' && (
        <p className="muted small" role="status" data-testid="transcript-cancelled">
          Transcription cancelled.
        </p>
      )}

      {state.error && (
        <p className="transcript__error" role="alert" data-testid="transcript-error">
          {state.error}
        </p>
      )}

      {state.result ? (
        state.result.chunks.length > 0 ? (
          <ul className="transcript__list" data-testid="transcript-list">
            {state.result.chunks.map((chunk, idx) => {
              const active =
                currentTime >= chunk.start &&
                (chunk.end === null || currentTime <= chunk.end);
              return (
                <li
                  key={`${chunk.start}-${idx}`}
                  className={`transcript__item${active ? ' transcript__item--on' : ''}`}
                >
                  <button
                    type="button"
                    className="transcript__time"
                    onClick={() => onSeek(chunk.start)}
                    title={`Jump to ${formatTime(chunk.start)}`}
                  >
                    {formatTime(chunk.start)}
                    {chunk.end !== null ? ` – ${formatTime(chunk.end)}` : ''}
                  </button>
                  <span className="transcript__text">{chunk.text}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="empty">
            <p>{state.result.text || 'No speech detected in this video.'}</p>
          </div>
        )
      ) : (
        !busy && (
          <div className="empty">
            <p>No transcript yet.</p>
            <p className="muted">
              {hasVideo
                ? 'Click “Transcribe audio” to run Whisper Tiny locally in your browser (cached after first download).'
                : 'Upload a video first to transcribe its speech locally with Whisper Tiny.'}
            </p>
          </div>
        )
      )}
    </section>
  );
}
