export const MIN_CLIP_SECONDS = 0.1;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Format seconds as m:ss.s (or h:mm:ss.s for long videos). */
export function formatTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const tenths = Math.floor(s * 10 + 1e-6) % 10;
  const whole = Math.floor(s + 1e-6);
  const sec = whole % 60;
  const min = Math.floor(whole / 60) % 60;
  const hr = Math.floor(whole / 3600);
  const ss = String(sec).padStart(2, '0');
  return hr > 0
    ? `${hr}:${String(min).padStart(2, '0')}:${ss}.${tenths}`
    : `${min}:${ss}.${tenths}`;
}

/** Parse "90", "1:30", "1:30.5" or "1:02:03" into seconds. Returns null if invalid. */
export function parseTime(input: string): number | null {
  const parts = input.trim().split(':');
  if (parts.length < 1 || parts.length > 3) return null;
  let total = 0;
  for (const part of parts) {
    if (!/^\d+(\.\d+)?$/.test(part)) return null;
    total = total * 60 + Number(part);
  }
  return Number.isFinite(total) ? total : null;
}
