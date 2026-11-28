import { useEffect, useMemo, useRef, useState } from 'react';
import { compileStoryboard } from '../lib/animation/compiler';
import { animationCanvasSize, canvas2DRenderer } from '../lib/animation/renderer2d';
import { clamp, formatTime } from '../lib/time';
import type { StoryboardScene, VideoStyle } from '../lib/storyboard';
import type { Ratio } from '../types';

const PREVIEW_RATIOS: Ratio[] = ['9:16', '1:1', '16:9'];

interface AnimationPreviewProps {
  scenes: StoryboardScene[];
  captions: boolean;
  style: VideoStyle;
  audioUrl?: string | null;
  ratio?: Ratio;
  onRatioChange?: (ratio: Ratio) => void;
}

export function AnimationPreview({
  scenes,
  captions,
  style,
  audioUrl = null,
  ratio: controlledRatio,
  onRatioChange,
}: AnimationPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const narrationRef = useRef<HTMLAudioElement>(null);
  const [internalRatio, setInternalRatio] = useState<Ratio>('9:16');
  const ratio = controlledRatio ?? internalRatio;
  const setRatio = onRatioChange ?? setInternalRatio;
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [syncAudio, setSyncAudio] = useState(true);
  const timeRef = useRef(0);

  const timeline = useMemo(
    () => compileStoryboard(scenes, captions),
    [scenes, captions],
  );
  const { width, height } = animationCanvasSize(ratio);
  const hasScenes = timeline.scenes.length > 0 && timeline.totalDuration > 0;

  // Keep currentTime within bounds when scenes are edited or removed.
  useEffect(() => {
    if (!hasScenes) {
      setPlaying(false);
      narrationRef.current?.pause();
      timeRef.current = 0;
      setCurrentTime(0);
      return;
    }
    if (timeRef.current > timeline.totalDuration) {
      timeRef.current = 0;
      setCurrentTime(0);
      setPlaying(false);
      narrationRef.current?.pause();
    }
  }, [hasScenes, timeline.totalDuration]);

  // Render whenever timeline, ratio, or static currentTime changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas2DRenderer.renderFrame(canvas, timeline, timeRef.current);
  }, [timeline, width, height, currentTime]);

  // Sync optional narration audio element with animation playback state.
  useEffect(() => {
    const audio = narrationRef.current;
    if (!audio) return;
    if (playing && hasScenes && audioUrl && syncAudio) {
      const maxT = Number.isFinite(audio.duration) ? audio.duration : timeRef.current;
      if (timeRef.current < maxT) {
        audio.currentTime = timeRef.current;
        void audio.play().catch(() => undefined);
      } else {
        audio.pause();
      }
    } else {
      audio.pause();
    }
  }, [playing, hasScenes, audioUrl, syncAudio]);

  // Playback loop using requestAnimationFrame.
  useEffect(() => {
    if (!playing || !hasScenes) return;
    let raf = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      const next = timeRef.current + dt;

      if (next >= timeline.totalDuration) {
        timeRef.current = timeline.totalDuration;
        setCurrentTime(timeline.totalDuration);
        setPlaying(false);
        narrationRef.current?.pause();
        const canvas = canvasRef.current;
        if (canvas) canvas2DRenderer.renderFrame(canvas, timeline, timeline.totalDuration);
        return;
      }

      timeRef.current = next;
      setCurrentTime(next);
      const canvas = canvasRef.current;
      if (canvas) canvas2DRenderer.renderFrame(canvas, timeline, next);
      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, hasScenes, timeline]);

  const togglePlay = () => {
    if (!hasScenes) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (timeRef.current >= timeline.totalDuration - 0.02) {
      timeRef.current = 0;
      setCurrentTime(0);
    }
    setPlaying(true);
  };

  const restart = () => {
    if (!hasScenes) return;
    timeRef.current = 0;
    setCurrentTime(0);
    if (narrationRef.current) {
      narrationRef.current.currentTime = 0;
    }
    setPlaying(true);
  };

  const scrub = (t: number) => {
    const clamped = clamp(t, 0, timeline.totalDuration);
    timeRef.current = clamped;
    setCurrentTime(clamped);
    const audio = narrationRef.current;
    if (audio && Number.isFinite(audio.duration)) {
      audio.currentTime = Math.min(clamped, audio.duration);
    }
  };

  const activeSceneIdx = useMemo(() => {
    if (!hasScenes) return -1;
    const idx = timeline.scenes.findIndex((s) => currentTime < s.end);
    return idx === -1 ? timeline.scenes.length - 1 : idx;
  }, [hasScenes, timeline.scenes, currentTime]);

  return (
    <section className="card card--wide">
      <div className="transcript__head">
        <h2>
          5. Animation Preview
          <span className="pill" data-testid="anim-engine">2D Canvas</span>
          {hasScenes && activeSceneIdx >= 0 && (
            <span className="muted" data-testid="anim-scene-label">
              Scene {activeSceneIdx + 1} / {timeline.scenes.length}
            </span>
          )}
        </h2>
        <div className="anim-ratios" role="group" aria-label="Preview aspect ratio">
          {PREVIEW_RATIOS.map((r) => (
            <button
              key={r}
              type="button"
              className={`btn btn--small${ratio === r ? ' anim-ratio--on' : ''}`}
              aria-pressed={ratio === r}
              onClick={() => setRatio(r)}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {style === '3D' && (
        <p className="muted small" role="note" data-testid="anim-3d-note">
          3D rendering is not implemented yet — previewing with the modular 2D Canvas engine.
        </p>
      )}

      {audioUrl && <audio ref={narrationRef} src={audioUrl} preload="auto" hidden />}

      <div className="anim-stage">
        <canvas
          ref={canvasRef}
          className={`anim-canvas anim-canvas--${ratio.replace(':', '-')}`}
          width={width}
          height={height}
          aria-label="2D storyboard animation preview"
          data-testid="anim-canvas"
        />
      </div>

      <div className="anim-controls">
        <button
          type="button"
          className="btn btn--small"
          disabled={!hasScenes}
          onClick={togglePlay}
          data-testid="anim-play"
        >
          {playing ? '❚❚ Pause' : '▶ Play'}
        </button>
        <button
          type="button"
          className="btn btn--small"
          disabled={!hasScenes}
          onClick={restart}
          data-testid="anim-restart"
        >
          ↺ Restart
        </button>
        <input
          type="range"
          className="anim-scrub"
          aria-label="Animation timeline position"
          min={0}
          max={Math.max(0.1, timeline.totalDuration)}
          step={0.05}
          value={Math.min(currentTime, Math.max(0.1, timeline.totalDuration))}
          disabled={!hasScenes}
          onChange={(e) => scrub(Number(e.target.value))}
          data-testid="anim-scrub"
        />
        <span className="muted anim-clock" data-testid="anim-clock">
          {formatTime(currentTime)} / {formatTime(timeline.totalDuration)}
        </span>
        {audioUrl && (
          <label className="toggle small">
            <input
              type="checkbox"
              checked={syncAudio}
              onChange={(e) => setSyncAudio(e.target.checked)}
              data-testid="anim-sync-audio"
            />
            <span>Play narration</span>
          </label>
        )}
      </div>

      {!hasScenes && (
        <p className="muted small">
          Generate a storyboard or click “+ Add scene” above to preview real-time 2D animation.
        </p>
      )}
    </section>
  );
}
