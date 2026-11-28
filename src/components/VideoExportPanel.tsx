import { useEffect, useMemo, useRef, useState } from 'react';
import {
  EXPORT_FPS,
  detectExportCompatibility,
  exportStoryboardWebm,
  getExportDimensions,
} from '../lib/videoExport';
import type { ExportResolution, ExportVideoResult } from '../lib/videoExport';
import { formatTime } from '../lib/time';
import type { StoryboardScene } from '../lib/storyboard';
import type { Ratio } from '../types';

const EXPORT_RATIOS: Ratio[] = ['9:16', '1:1', '16:9'];
const RESOLUTIONS: { value: ExportResolution; label: string; badge: string }[] = [
  { value: '720p', label: '720p HD', badge: 'Fast · 5 Mbps' },
  { value: '1080p', label: '1080p Full HD', badge: 'Sharp · 8 Mbps' },
];

function formatBytes(bytes: number): string {
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(2)} MB`;
  return `${(bytes / 1e3).toFixed(1)} KB`;
}

interface VideoExportPanelProps {
  scenes: StoryboardScene[];
  captions: boolean;
  ratio: Ratio;
  onRatioChange: (ratio: Ratio) => void;
  audioUrl: string | null;
  audioDuration: number | null;
}

type ExportStage = 'idle' | 'exporting' | 'done' | 'cancelled' | 'error';

export function VideoExportPanel({
  scenes,
  captions,
  ratio,
  onRatioChange,
  audioUrl,
  audioDuration,
}: VideoExportPanelProps) {
  const [resolution, setResolution] = useState<ExportResolution>('720p');
  const [includeAudio, setIncludeAudio] = useState(true);
  const [stage, setStage] = useState<ExportStage>('idle');
  const [progress, setProgress] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [targetTotal, setTargetTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExportVideoResult | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const videoUrlRef = useRef<string | null>(null);

  const compat = useMemo(() => detectExportCompatibility(), []);
  const dims = getExportDimensions(ratio, resolution);
  const hasScenes = scenes.length > 0;
  const busy = stage === 'exporting';

  const replaceVideoUrl = (next: string | null) => {
    if (videoUrlRef.current && videoUrlRef.current !== next) {
      URL.revokeObjectURL(videoUrlRef.current);
    }
    videoUrlRef.current = next;
    setVideoUrl(next);
  };

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
        videoUrlRef.current = null;
      }
    };
  }, []);

  const startExport = async () => {
    if (!hasScenes || !compat.supported || busy) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setStage('exporting');
    setProgress(0);
    setElapsed(0);
    setError(null);

    try {
      const exported = await exportStoryboardWebm({
        scenes,
        captions,
        ratio,
        resolution,
        audioUrl,
        includeAudio: Boolean(includeAudio && audioUrl),
        signal: controller.signal,
        onProgress: (info) => {
          setProgress(info.percent);
          setElapsed(info.elapsed);
          setTargetTotal(info.totalDuration);
        },
      });

      const url = URL.createObjectURL(exported.blob);
      replaceVideoUrl(url);
      setResult(exported);
      setStage('done');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStage('cancelled');
        return;
      }
      setStage('error');
      setError(err instanceof Error ? err.message : 'Video export failed.');
    }
  };

  const cancelExport = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStage('cancelled');
  };

  const downloadFilename = result
    ? `clipor-video-${result.width}x${result.height}-${EXPORT_FPS}fps.webm`
    : `clipor-video-${resolution}.webm`;

  return (
    <section className="card card--wide" id="video-export-panel" aria-label="Video Export">
      <div className="transcript__head">
        <h2>
          6. Video Export
          <span
            className={compat.supported ? 'pill' : 'badge'}
            data-testid="export-compat"
          >
            {compat.codecLabel}
          </span>
          <span className="muted" data-testid="export-dims">
            {dims.width} × {dims.height} · {EXPORT_FPS} FPS
          </span>
        </h2>

        <div className="generator-actions">
          {busy ? (
            <button
              type="button"
              className="btn btn--small btn--danger"
              onClick={cancelExport}
              data-testid="export-cancel"
            >
              Cancel Export
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--small btn--accent"
              disabled={!hasScenes || !compat.supported}
              onClick={() => void startExport()}
              data-testid="export-start"
            >
              {result ? 'Re-export WebM Video' : 'Export WebM Video'}
            </button>
          )}

          {videoUrl && result && !busy && (
            <a
              className="btn btn--small tts-download"
              href={videoUrl}
              download={downloadFilename}
              data-testid="export-download"
            >
              ⬇ Download WebM ({formatBytes(result.sizeBytes)})
            </a>
          )}
        </div>
      </div>

      {!compat.supported && compat.reason && (
        <p className="transcript__error" role="alert" data-testid="export-unsupported">
          {compat.reason}
        </p>
      )}

      <div className="export-controls">
        <fieldset className="field" disabled={busy}>
          <legend>Resolution ({EXPORT_FPS} FPS)</legend>
          <div className="ratios ratios--2col">
            {RESOLUTIONS.map((resOpt) => (
              <label
                key={resOpt.value}
                className={`ratio${resolution === resOpt.value ? ' ratio--on' : ''}`}
              >
                <input
                  type="radio"
                  name="export-resolution"
                  value={resOpt.value}
                  checked={resolution === resOpt.value}
                  onChange={() => setResolution(resOpt.value)}
                />
                <span className="ratio__label">{resOpt.label}</span>
                <span className="muted">{resOpt.badge}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="export-options">
          <fieldset className="field" disabled={busy}>
            <legend>Aspect ratio</legend>
            <div className="anim-ratios" role="group" aria-label="Export aspect ratio">
              {EXPORT_RATIOS.map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`btn btn--small${ratio === r ? ' anim-ratio--on' : ''}`}
                  aria-pressed={ratio === r}
                  onClick={() => onRatioChange(r)}
                  data-testid={`export-ratio-${r}`}
                >
                  {r}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="export-toggles">
            <label className="toggle small">
              <input
                type="checkbox"
                checked={Boolean(includeAudio && audioUrl && compat.audioSupported)}
                disabled={busy || !audioUrl || !compat.audioSupported}
                onChange={(e) => setIncludeAudio(e.target.checked)}
                data-testid="export-include-audio"
              />
              <span>
                {audioUrl
                  ? `Include narration audio${audioDuration ? ` (${audioDuration.toFixed(1)}s)` : ''}`
                  : 'No narration audio generated yet (exports silent WebM)'}
              </span>
            </label>
            <span className="muted small">
              Captions: <b>{captions ? 'Burned in' : 'Off'}</b>
            </span>
          </div>
        </div>
      </div>

      {busy && (
        <div className="transcript__status" role="status" data-testid="export-status">
          <div className="transcript__status-row">
            <span>
              Encoding {dims.width}×{dims.height} @ {EXPORT_FPS} FPS ({compat.codecLabel})…{' '}
              {formatTime(elapsed)} / {formatTime(targetTotal)}
            </span>
            <b data-testid="export-percent">{progress}%</b>
          </div>
          <div className="progress-track">
            <div className="progress-bar" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      {stage === 'cancelled' && (
        <p className="muted small" role="status" data-testid="export-cancelled">
          Video export cancelled.
        </p>
      )}

      {error && (
        <p className="transcript__error" role="alert" data-testid="export-error">
          {error}
        </p>
      )}

      {videoUrl && result ? (
        <div className="export-result" data-testid="export-result">
          <video
            key={videoUrl}
            className={`anim-canvas anim-canvas--${ratio.replace(':', '-')}`}
            src={videoUrl}
            controls
            playsInline
            preload="metadata"
            data-testid="export-video"
          />
          <div className="tts-meta muted small" data-testid="export-meta">
            <span>
              <b>
                {result.width}×{result.height}
              </b>{' '}
              · <b>{result.fps} FPS</b> · {result.codecLabel} ·{' '}
              {result.hasAudio ? 'Synchronized narration + captions' : 'Video + captions (no audio)'}
            </span>
            <span>
              Duration: <b>{result.duration.toFixed(2)}s</b> · Size:{' '}
              <b>{formatBytes(result.sizeBytes)}</b>
            </span>
          </div>
        </div>
      ) : (
        !busy && (
          <div className="empty">
            <p>No exported video yet.</p>
            <p className="muted">
              {hasScenes
                ? 'Choose 720p or 1080p above and click “Export WebM Video” to render and encode a downloadable WebM file in your browser.'
                : 'Add or generate storyboard scenes above first to enable 720p / 1080p WebM video export.'}
            </p>
          </div>
        )
      )}
    </section>
  );
}
