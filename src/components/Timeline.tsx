import { useRef } from 'react';
import type { PointerEvent } from 'react';
import { MIN_CLIP_SECONDS, clamp } from '../lib/time';
import type { ClipSelection } from '../types';

interface TimelineProps {
  duration: number;
  currentTime: number;
  clips: ClipSelection[];
  selectedId: number | null;
  onSeek: (t: number) => void;
  onSelect: (id: number) => void;
  onChange: (id: number, start: number, end: number) => void;
}

type Drag = { id: number; edge: 'start' | 'end' };

export function Timeline({
  duration,
  currentTime,
  clips,
  selectedId,
  onSeek,
  onSelect,
  onChange,
}: TimelineProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);

  const pct = (t: number) => (duration > 0 ? (t / duration) * 100 : 0);

  const timeFromX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return clamp((clientX - rect.left) / rect.width, 0, 1) * duration;
  };

  const applyDrag = (clientX: number) => {
    const d = drag.current;
    if (!d) return;
    const clip = clips.find((c) => c.id === d.id);
    if (!clip) return;
    const t = timeFromX(clientX);
    if (d.edge === 'start') {
      onChange(clip.id, clamp(t, 0, clip.end - MIN_CLIP_SECONDS), clip.end);
    } else {
      onChange(clip.id, clip.start, clamp(t, clip.start + MIN_CLIP_SECONDS, duration));
    }
  };

  const startDrag = (e: PointerEvent<HTMLDivElement>, id: number, edge: Drag['edge']) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id, edge };
    onSelect(id);
  };

  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const nudge = (key: string, clip: ClipSelection, edge: Drag['edge']): boolean => {
    const step = 0.1;
    const dir = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
    if (!dir) return false;
    if (edge === 'start') {
      onChange(clip.id, clamp(clip.start + dir * step, 0, clip.end - MIN_CLIP_SECONDS), clip.end);
    } else {
      onChange(clip.id, clip.start, clamp(clip.end + dir * step, clip.start + MIN_CLIP_SECONDS, duration));
    }
    return true;
  };

  return (
    <div
      className="timeline"
      ref={trackRef}
      onPointerDown={(e) => onSeek(timeFromX(e.clientX))}
    >
      {clips.map((c, i) => {
        const selected = c.id === selectedId;
        return (
          <div
            key={c.id}
            className={`tl-clip${selected ? ' tl-clip--on' : ''}`}
            style={{ left: `${pct(c.start)}%`, width: `${pct(c.end - c.start)}%` }}
            onPointerDown={(e) => {
              e.stopPropagation();
              onSelect(c.id);
              onSeek(timeFromX(e.clientX));
            }}
            title={`Clip ${i + 1}`}
          >
            <span className="tl-clip__label">{i + 1}</span>
            {selected && (
              <>
                <div
                  className="tl-handle tl-handle--start"
                  role="slider"
                  tabIndex={0}
                  aria-label={`Clip ${i + 1} start`}
                  aria-valuemin={0}
                  aria-valuemax={duration}
                  aria-valuenow={c.start}
                  onPointerDown={(e) => startDrag(e, c.id, 'start')}
                  onPointerMove={(e) => applyDrag(e.clientX)}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onKeyDown={(e) => {
                    if (nudge(e.key, c, 'start')) e.preventDefault();
                  }}
                />
                <div
                  className="tl-handle tl-handle--end"
                  role="slider"
                  tabIndex={0}
                  aria-label={`Clip ${i + 1} end`}
                  aria-valuemin={0}
                  aria-valuemax={duration}
                  aria-valuenow={c.end}
                  onPointerDown={(e) => startDrag(e, c.id, 'end')}
                  onPointerMove={(e) => applyDrag(e.clientX)}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onKeyDown={(e) => {
                    if (nudge(e.key, c, 'end')) e.preventDefault();
                  }}
                />
              </>
            )}
          </div>
        );
      })}
      <div className="tl-playhead" style={{ left: `${pct(currentTime)}%` }} />
    </div>
  );
}
