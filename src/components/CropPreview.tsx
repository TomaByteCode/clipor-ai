import { useEffect, useRef } from 'react';
import type { PointerEvent, RefObject } from 'react';
import { canvasDimensions, computeCropRect } from '../lib/crop';
import { clamp } from '../lib/time';
import type { CropSettings } from '../types';

interface CropPreviewProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  crop: CropSettings;
  label: string;
  onChange: (next: CropSettings) => void;
}

interface DragState {
  startX: number;
  startY: number;
  cropX: number;
  cropY: number;
}

export function CropPreview({ videoRef, crop, label, onChange }: CropPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const cropRef = useRef(crop);
  cropRef.current = crop;

  const { width, height } = canvasDimensions(crop.ratio);

  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let vfcId = 0;

    const draw = () => {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
        return;
      }
      const { sx, sy, sw, sh } = computeCropRect(
        video.videoWidth,
        video.videoHeight,
        cropRef.current,
      );
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    };

    const tick = () => {
      draw();
      if (video && !video.paused && !video.ended) {
        raf = requestAnimationFrame(tick);
      }
    };

    const onVideoFrame = () => {
      draw();
      if (video && !video.paused && !video.ended && 'requestVideoFrameCallback' in video) {
        vfcId = video.requestVideoFrameCallback(onVideoFrame);
      }
    };

    const scheduleDraw = () => {
      draw();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
      if (video && 'requestVideoFrameCallback' in video) {
        video.cancelVideoFrameCallback(vfcId);
        vfcId = video.requestVideoFrameCallback(onVideoFrame);
      }
    };

    scheduleDraw();
    if (video) {
      video.addEventListener('play', scheduleDraw);
      video.addEventListener('seeked', scheduleDraw);
      video.addEventListener('loadeddata', scheduleDraw);
      video.addEventListener('canplay', scheduleDraw);
      video.addEventListener('durationchange', scheduleDraw);
      video.addEventListener('timeupdate', scheduleDraw);
    }

    return () => {
      cancelAnimationFrame(raf);
      if (video) {
        if ('cancelVideoFrameCallback' in video) {
          video.cancelVideoFrameCallback(vfcId);
        }
        video.removeEventListener('play', scheduleDraw);
        video.removeEventListener('seeked', scheduleDraw);
        video.removeEventListener('loadeddata', scheduleDraw);
        video.removeEventListener('canplay', scheduleDraw);
        video.removeEventListener('durationchange', scheduleDraw);
        video.removeEventListener('timeupdate', scheduleDraw);
      }
    };
  }, [videoRef, crop]);

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      cropX: crop.x,
      cropY: crop.y,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!drag || !video || !canvas || video.videoWidth === 0) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const { sw, sh, maxOffsetX, maxOffsetY } = computeCropRect(
      video.videoWidth,
      video.videoHeight,
      crop,
    );

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const nextX =
      maxOffsetX > 0 ? clamp(drag.cropX - ((dx / rect.width) * sw) / maxOffsetX, -1, 1) : 0;
    const nextY =
      maxOffsetY > 0 ? clamp(drag.cropY - ((dy / rect.height) * sh) / maxOffsetY, -1, 1) : 0;

    onChange({ ...crop, x: nextX, y: nextY });
  };

  const onPointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const isDefault = crop.x === 0 && crop.y === 0 && crop.zoom === 1;

  return (
    <div className="crop-panel">
      <div className="crop-panel__head">
        <span className="muted" data-testid="crop-target">{label}</span>
        <button
          type="button"
          className="btn btn--small"
          disabled={isDefault}
          onClick={() => onChange({ ...crop, x: 0, y: 0, zoom: 1 })}
        >
          Reset
        </button>
      </div>

      <div className="crop-stage">
        <canvas
          ref={canvasRef}
          className={`crop-canvas crop-canvas--${crop.ratio.replace(':', '-')}`}
          width={width}
          height={height}
          aria-label="Cropped video preview (drag to reposition)"
          data-testid="crop-canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
      </div>
      <p className="muted small crop-hint">Drag preview to reposition</p>

      <div className="field crop-slider">
        <label htmlFor="crop-zoom">
          Zoom <b data-testid="crop-zoom-val">{crop.zoom.toFixed(1)}×</b>
        </label>
        <input
          id="crop-zoom"
          type="range"
          min={1}
          max={3}
          step={0.1}
          value={crop.zoom}
          onChange={(e) => onChange({ ...crop, zoom: Number(e.target.value) })}
        />
      </div>

      <div className="crop-pos">
        <div className="field">
          <label htmlFor="crop-x">
            Pan X <b data-testid="crop-x-val">{Math.round(crop.x * 100)}%</b>
          </label>
          <input
            id="crop-x"
            type="range"
            min={-1}
            max={1}
            step={0.05}
            value={crop.x}
            onChange={(e) => onChange({ ...crop, x: Number(e.target.value) })}
          />
        </div>
        <div className="field">
          <label htmlFor="crop-y">
            Pan Y <b data-testid="crop-y-val">{Math.round(crop.y * 100)}%</b>
          </label>
          <input
            id="crop-y"
            type="range"
            min={-1}
            max={1}
            step={0.05}
            value={crop.y}
            onChange={(e) => onChange({ ...crop, y: Number(e.target.value) })}
          />
        </div>
      </div>
    </div>
  );
}
