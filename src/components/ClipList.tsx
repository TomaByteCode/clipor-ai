import { useEffect, useState } from 'react';
import { MIN_CLIP_SECONDS, clamp, formatTime, parseTime } from '../lib/time';
import type { ClipSelection } from '../types';

interface TimeFieldProps {
  label: string;
  value: number;
  onCommit: (t: number) => void;
}

function TimeField({ label, value, onCommit }: TimeFieldProps) {
  const [text, setText] = useState(formatTime(value));

  useEffect(() => {
    setText(formatTime(value));
  }, [value]);

  const commit = () => {
    const t = parseTime(text);
    if (t === null) {
      setText(formatTime(value));
      return;
    }
    onCommit(t);
    setText(formatTime(value));
  };

  return (
    <input
      className="time-input"
      aria-label={label}
      value={text}
      inputMode="decimal"
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setText(formatTime(value));
      }}
    />
  );
}

interface ClipListProps {
  clips: ClipSelection[];
  selectedId: number | null;
  previewId: number | null;
  duration: number;
  currentTime: number;
  minLen: number;
  maxLen: number;
  onSelect: (id: number) => void;
  onChange: (id: number, start: number, end: number) => void;
  onRemove: (id: number) => void;
  onPreview: (id: number) => void;
  onStopPreview: () => void;
}

export function ClipList({
  clips,
  selectedId,
  previewId,
  duration,
  currentTime,
  minLen,
  maxLen,
  onSelect,
  onChange,
  onRemove,
  onPreview,
  onStopPreview,
}: ClipListProps) {
  if (clips.length === 0) {
    return (
      <div className="empty">
        <p>No selections yet.</p>
        <p className="muted">Click “Add clip” to mark a segment at the playhead.</p>
      </div>
    );
  }

  return (
    <ul className="cliplist">
      {clips.map((c, i) => {
        const len = c.end - c.start;
        const warn =
          len < minLen - 1e-6
            ? `Shorter than your ${minLen}s minimum`
            : len > maxLen + 1e-6
              ? `Longer than your ${maxLen}s maximum`
              : null;
        const previewing = previewId === c.id;
        return (
          <li
            key={c.id}
            className={`clipitem${c.id === selectedId ? ' clipitem--on' : ''}`}
            onClick={() => onSelect(c.id)}
          >
            <div className="clipitem__head">
              <b>Clip {i + 1}</b>
              <div className="clipitem__meta">
                <span className="crop-tag" data-testid={`crop-${i}`}>
                  {c.crop.ratio} · {c.crop.zoom.toFixed(1)}×
                </span>
                <span className="clipitem__dur" data-testid={`dur-${i}`}>
                  {formatTime(len)}
                </span>
              </div>
            </div>
            <div className="clipitem__times">
              <label>
                <span className="muted">Start</span>
                <TimeField
                  label={`Clip ${i + 1} start time`}
                  value={c.start}
                  onCommit={(t) =>
                    onChange(c.id, clamp(t, 0, c.end - MIN_CLIP_SECONDS), c.end)
                  }
                />
              </label>
              <button
                className="btn btn--small"
                title="Set start to playhead"
                onClick={() =>
                  onChange(c.id, clamp(currentTime, 0, c.end - MIN_CLIP_SECONDS), c.end)
                }
              >
                ⇤ Playhead
              </button>
              <label>
                <span className="muted">End</span>
                <TimeField
                  label={`Clip ${i + 1} end time`}
                  value={c.end}
                  onCommit={(t) =>
                    onChange(c.id, c.start, clamp(t, c.start + MIN_CLIP_SECONDS, duration))
                  }
                />
              </label>
              <button
                className="btn btn--small"
                title="Set end to playhead"
                onClick={() =>
                  onChange(
                    c.id,
                    c.start,
                    clamp(currentTime, c.start + MIN_CLIP_SECONDS, duration),
                  )
                }
              >
                Playhead ⇥
              </button>
            </div>
            {warn && <p className="small warn">{warn}</p>}
            <div className="clipitem__actions">
              {previewing ? (
                <button className="btn btn--small" onClick={onStopPreview}>
                  ■ Stop
                </button>
              ) : (
                <button className="btn btn--small" onClick={() => onPreview(c.id)}>
                  ▶ Preview
                </button>
              )}
              <button
                className="btn btn--small btn--danger"
                onClick={() => onRemove(c.id)}
              >
                Remove
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
