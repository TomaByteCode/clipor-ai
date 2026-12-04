import { useEffect, useRef, useState } from 'react';
import { UploadZone } from './components/UploadZone';
import { Timeline } from './components/Timeline';
import { ClipList } from './components/ClipList';
import { CropPreview } from './components/CropPreview';
import { TranscriptPanel } from './components/TranscriptPanel';
import type { TranscribeState } from './components/TranscriptPanel';
import { VideoGenerator } from './components/VideoGenerator';
import { findHighlights } from './lib/highlights';
import { formatTime } from './lib/time';
import { DEFAULT_CROP } from './lib/crop';
import { extractAudio16kMono } from './lib/audio';
import type { WorkerResponse } from './workers/transcribe.worker';
import type { ClipSelection, CropSettings, Ratio } from './types';

type AppMode = 'clipper' | 'generator';

const INITIAL_TRANSCRIPT: TranscribeState = {
  stage: 'idle',
  message: '',
  progress: null,
  downloadFile: null,
  device: null,
  result: null,
  error: null,
};

const RATIOS: { value: Ratio; label: string; hint: string }[] = [
  { value: '9:16', label: '9:16', hint: 'Shorts / Reels / TikTok' },
  { value: '1:1', label: '1:1', hint: 'Square feed' },
  { value: '16:9', label: '16:9', hint: 'Landscape' },
];

function formatSize(bytes: number): string {
  return bytes > 1e9
    ? `${(bytes / 1e9).toFixed(2)} GB`
    : `${(bytes / 1e6).toFixed(1)} MB`;
}

export function App() {
  const [mode, setMode] = useState<AppMode>('clipper');
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [defaultCrop, setDefaultCrop] = useState<CropSettings>(DEFAULT_CROP);
  const [minDur, setMinDur] = useState(15);
  const [maxDur, setMaxDur] = useState(60);
  const [notice, setNotice] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const resolvingDurationRef = useRef(false);
  const workerRef = useRef<Worker | null>(null);
  const extractAbortRef = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [clips, setClips] = useState<ClipSelection[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [transcript, setTranscript] = useState<TranscribeState>(INITIAL_TRANSCRIPT);

  const selectedIndex = clips.findIndex((c) => c.id === selectedId);
  const selectedClip = selectedIndex >= 0 ? clips[selectedIndex] : null;
  const activeCrop = selectedClip ? selectedClip.crop : defaultCrop;

  // Revoke the object URL when it changes or on unmount.
  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);

  // Terminate worker and abort extraction on unmount.
  useEffect(() => {
    return () => {
      extractAbortRef.current?.abort();
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const stopTranscription = (nextStage: 'idle' | 'cancelled') => {
    extractAbortRef.current?.abort();
    extractAbortRef.current = null;
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setTranscript((prev) =>
      nextStage === 'idle'
        ? INITIAL_TRANSCRIPT
        : {
            ...INITIAL_TRANSCRIPT,
            stage: 'cancelled',
            result: prev.result,
            device: prev.device,
          },
    );
  };

  const resetTrim = () => {
    stopTranscription('idle');
    setDuration(0);
    setCurrentTime(0);
    setClips([]);
    setSelectedId(null);
    setPreviewId(null);
    setDefaultCrop((prev) => ({ ...DEFAULT_CROP, ratio: prev.ratio }));
  };

  const handleFile = (f: File) => {
    resetTrim();
    setFile(f);
    setUrl(URL.createObjectURL(f));
    setNotice('');
  };

  const clear = () => {
    resetTrim();
    setFile(null);
    setUrl(null);
    setNotice('');
  };

  const startTranscription = async () => {
    if (!file) return;
    extractAbortRef.current?.abort();
    const controller = new AbortController();
    extractAbortRef.current = controller;

    setTranscript({
      ...INITIAL_TRANSCRIPT,
      stage: 'extracting',
      message: 'Extracting 16 kHz audio from video…',
    });

    let audio: Float32Array;
    try {
      audio = await extractAudio16kMono(file, controller.signal);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setTranscript({
        ...INITIAL_TRANSCRIPT,
        stage: 'error',
        error: err instanceof Error ? err.message : 'Failed to extract audio.',
      });
      return;
    }

    if (controller.signal.aborted) return;

    // Reuse warm worker if available, otherwise spawn a new module worker.
    let worker = workerRef.current;
    if (!worker) {
      worker = new Worker(
        new URL('./workers/transcribe.worker.ts', import.meta.url),
        { type: 'module' },
      );
      workerRef.current = worker;
    }

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'status') {
        setTranscript((prev) => ({
          ...prev,
          stage: msg.stage,
          message: msg.message,
          device: msg.device ?? prev.device,
          progress: msg.stage === 'transcribing' ? 0 : prev.progress,
          downloadFile: msg.stage === 'transcribing' ? null : prev.downloadFile,
        }));
      } else if (msg.type === 'download') {
        setTranscript((prev) => ({
          ...prev,
          stage: 'loading',
          message: `Downloading Whisper Tiny model…`,
          downloadFile: msg.file,
          progress: msg.progress,
        }));
      } else if (msg.type === 'transcribe-progress') {
        setTranscript((prev) => ({
          ...prev,
          stage: 'transcribing',
          progress: msg.progress,
        }));
      } else if (msg.type === 'complete') {
        setTranscript({
          stage: 'done',
          message: 'Transcription complete.',
          progress: 100,
          downloadFile: null,
          device: msg.device,
          result: { text: msg.text, chunks: msg.chunks, device: msg.device },
          error: null,
        });
      } else if (msg.type === 'error') {
        setTranscript((prev) => ({
          ...prev,
          stage: 'error',
          progress: null,
          downloadFile: null,
          error: msg.message,
        }));
      }
    };

    worker.onerror = (event) => {
      const detail =
        event.message ||
        (event.filename
          ? `Worker script error in ${event.filename}:${event.lineno}:${event.colno}`
          : 'Transcription worker failed to load or execute (check browser console for details).');
      setTranscript((prev) => ({
        ...prev,
        stage: 'error',
        progress: null,
        downloadFile: null,
        error: detail,
      }));
      workerRef.current?.terminate();
      workerRef.current = null;
    };

    setTranscript((prev) => ({
      ...prev,
      stage: 'loading',
      message: 'Starting Whisper Tiny worker…',
    }));

    worker.postMessage({ type: 'transcribe', audio }, [audio.buffer]);
  };

  const seek = (t: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = t;
    setCurrentTime(t);
  };

  const updateCrop = (next: CropSettings) => {
    if (selectedId !== null) {
      setClips((prev) =>
        prev.map((c) => (c.id === selectedId ? { ...c, crop: next } : c)),
      );
    } else {
      setDefaultCrop(next);
    }
  };

  const addClip = () => {
    if (duration <= 0) return;
    const len = Math.min(minDur, duration);
    let start = currentTime;
    if (start > duration - len) start = Math.max(0, duration - len);
    const clip: ClipSelection = {
      id: nextId.current++,
      start,
      end: Math.min(duration, start + len),
      crop: { ...activeCrop },
    };
    setClips((prev) => [...prev, clip]);
    setSelectedId(clip.id);
  };

  const generateClips = () => {
    if (!transcript.result) {
      setNotice('Transcribe audio first, then generate suggested clips.');
      return;
    }
    const suggestions = findHighlights(transcript.result.chunks, duration, minDur, maxDur);
    if (!suggestions.length) {
      setNotice('No timestamped speech found. Try another video or add a clip manually.');
      return;
    }
    const generated = suggestions.map(range => ({ ...range, id: nextId.current++, crop: { ...defaultCrop } }));
    stopPreview();
    setClips(previous => [...previous, ...generated]);
    setSelectedId(generated[0].id);
    setNotice(`${generated.length} speech-based suggestions added. Review them before export.`);
  };

  const updateClip = (id: number, start: number, end: number) => {
    setClips((prev) => prev.map((c) => (c.id === id ? { ...c, start, end } : c)));
  };

  const removeClip = (id: number) => {
    setClips((prev) => prev.filter((c) => c.id !== id));
    setSelectedId((s) => (s === id ? null : s));
    if (previewId === id) {
      videoRef.current?.pause();
      setPreviewId(null);
    }
  };

  const startPreview = (id: number) => {
    const clip = clips.find((c) => c.id === id);
    const v = videoRef.current;
    if (!clip || !v) return;
    setSelectedId(id);
    v.currentTime = clip.start;
    setPreviewId(id);
    void v.play().catch(() => setPreviewId(null));
  };

  const stopPreview = () => {
    videoRef.current?.pause();
    setPreviewId(null);
  };

  // While previewing a selection, stop precisely at its end.
  useEffect(() => {
    if (previewId === null) return;
    const clip = clips.find((c) => c.id === previewId);
    if (!clip) return;
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (!v) return;
      if (v.currentTime >= clip.end - 0.02) {
        v.pause();
        v.currentTime = clip.end;
        setCurrentTime(clip.end);
        setPreviewId(null);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [previewId, clips]);

  const onMin = (v: number) => {
    setMinDur(v);
    if (v > maxDur) setMaxDur(v);
  };
  const onMax = (v: number) => {
    setMaxDur(v);
    if (v < minDur) setMinDur(v);
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand__logo" aria-hidden="true">✂</span>
          <span>Clipor AI</span>
        </div>

        <nav className="tabs" role="tablist" aria-label="Workspace mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'clipper'}
            className={`tab${mode === 'clipper' ? ' tab--on' : ''}`}
            onClick={() => setMode('clipper')}
          >
            AI Clipper
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'generator'}
            className={`tab${mode === 'generator' ? ' tab--on' : ''}`}
            onClick={() => setMode('generator')}
          >
            AI Video Generator
          </button>
        </nav>

        <span className="muted">Free · open source · runs in your browser</span>
      </header>

      <div hidden={mode !== 'clipper'}>
        <div className="banner" role="note">
          <strong>Early preview.</strong> Generate speech-based clip suggestions after local transcription. Video files stay in your browser. Clip export is not yet available.
        </div>

        <main className="grid">
        <section className="card card--main">
          <h2>1. Video</h2>
          {file && url ? (
            <>
              <video
                ref={videoRef}
                className="preview"
                src={url}
                controls
                playsInline
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (Number.isFinite(v.duration)) {
                    resolvingDurationRef.current = false;
                    setDuration(v.duration);
                  } else {
                    // Some WebM files report Infinity; seeking far forces the real duration.
                    resolvingDurationRef.current = true;
                    v.currentTime = 1e101;
                  }
                }}
                onDurationChange={(e) => {
                  const v = e.currentTarget;
                  if (Number.isFinite(v.duration) && v.duration > 0) {
                    setDuration(v.duration);
                    if (resolvingDurationRef.current || v.currentTime > v.duration) {
                      resolvingDurationRef.current = false;
                      v.currentTime = 0;
                    }
                  }
                }}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onPause={() => setPreviewId(null)}
              />
              <div className="filebar">
                <div>
                  <div className="filename">{file.name}</div>
                  <div className="muted">{formatSize(file.size)}</div>
                </div>
                <button className="btn btn--ghost" onClick={clear}>
                  Remove
                </button>
              </div>

              {duration > 0 && Number.isFinite(duration) ? (
                <div className="trim">
                  <div className="trim__head">
                    <h3>Timeline</h3>
                    <span className="muted" data-testid="clock">
                      {formatTime(currentTime)} / {formatTime(duration)}
                    </span>
                  </div>
                  <Timeline
                    duration={duration}
                    currentTime={currentTime}
                    clips={clips}
                    selectedId={selectedId}
                    onSeek={seek}
                    onSelect={setSelectedId}
                    onChange={updateClip}
                  />
                  <div className="trim__head">
                    <h3>Clip selections ({clips.length})</h3>
                    <button className="btn btn--small" onClick={addClip}>
                      + Add clip
                    </button>
                  </div>
                  <ClipList
                    clips={clips}
                    selectedId={selectedId}
                    previewId={previewId}
                    duration={duration}
                    currentTime={currentTime}
                    minLen={minDur}
                    maxLen={maxDur}
                    onSelect={setSelectedId}
                    onChange={updateClip}
                    onRemove={removeClip}
                    onPreview={startPreview}
                    onStopPreview={stopPreview}
                  />
                </div>
              ) : (
                <p className="muted small">Loading video metadata…</p>
              )}
            </>
          ) : (
            <>
              <UploadZone onFile={handleFile} />
              <div className="preview preview--empty">Video preview appears here</div>
            </>
          )}
        </section>

        <aside className="card">
          <h2>2. Settings</h2>

          <fieldset className="field">
            <legend>Aspect ratio</legend>
            <div className="ratios">
              {RATIOS.map((r) => (
                <label
                  key={r.value}
                  className={`ratio${activeCrop.ratio === r.value ? ' ratio--on' : ''}`}
                >
                  <input
                    type="radio"
                    name="ratio"
                    value={r.value}
                    checked={activeCrop.ratio === r.value}
                    onChange={() => updateCrop({ ...activeCrop, ratio: r.value })}
                  />
                  <span className="ratio__label">{r.label}</span>
                  <span className="muted">{r.hint}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {file && url && (
            <CropPreview
              videoRef={videoRef}
              crop={activeCrop}
              label={
                selectedClip
                  ? `Cropping Clip ${selectedIndex + 1}`
                  : 'Default crop preview'
              }
              onChange={updateCrop}
            />
          )}

          <div className="field">
            <label htmlFor="min">
              Min clip length <b>{minDur}s</b>
            </label>
            <input
              id="min"
              type="range"
              min={5}
              max={120}
              step={5}
              value={minDur}
              onChange={(e) => onMin(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="max">
              Max clip length <b>{maxDur}s</b>
            </label>
            <input
              id="max"
              type="range"
              min={5}
              max={180}
              step={5}
              value={maxDur}
              onChange={(e) => onMax(Number(e.target.value))}
            />
          </div>

          <button
            className="btn btn--primary"
            disabled={!file || duration <= 0}
            onClick={generateClips}
          >
            Generate Clips
          </button>
          {!file && <p className="muted small">Add a video to enable.</p>}
          {notice && (
            <p className="notice" role="status">
              {notice}
            </p>
          )}
        </aside>

        <section className="card card--wide">
          <h2>
            3. Clip suggestions
          </h2>
          <p className="muted">Speech-based suggestions appear in the timeline above. Preview and adjust their boundaries there. Export is not yet available.</p>
          <p>{clips.length} clip selection(s)</p>
        </section>

        <TranscriptPanel
          hasVideo={Boolean(file && url)}
          currentTime={currentTime}
          state={transcript}
          onStart={() => void startTranscription()}
          onCancel={() => stopTranscription('cancelled')}
          onSeek={seek}
        />
        </main>
      </div>

      <div hidden={mode !== 'generator'}>
        <VideoGenerator />
      </div>
    </div>
  );
}

export default App;
