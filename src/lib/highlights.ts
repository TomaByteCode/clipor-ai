import type { TranscriptChunk } from '../types';

export interface Highlight { start: number; end: number }

/** Rank speech-heavy windows, with a small bonus for question and hook phrases. */
export function findHighlights(chunks: TranscriptChunk[], duration: number, min: number, max: number): Highlight[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const low = Math.min(duration, Math.max(0.1, min));
  const high = Math.min(duration, Math.max(low, max));
  const valid = chunks.filter(c => Number.isFinite(c.start) && c.start >= 0 && c.start < duration && c.text.trim()).sort((a,b) => a.start-b.start);
  const candidates: (Highlight & { score: number })[] = [];
  for (const chunk of valid) {
    const start = Math.min(chunk.start, duration - low);
    const end = Math.min(duration, start + high);
    const speech = valid.filter(c => c.start >= start && c.start < end);
    const text = speech.map(c => c.text).join(' ');
    const words = text.trim().split(/\s+/).length;
    const hooks = (text.match(/\?|\b(why|how|imagine|secret|mistake|important|never)\b/gi) ?? []).length;
    const last = speech[speech.length - 1];
    const finish = Math.min(end, Math.max(start + low, last?.end ?? end));
    candidates.push({start, end: finish, score: words / (finish-start) + hooks * 0.25});
  }
  candidates.sort((a,b) => b.score-a.score);
  const chosen: Highlight[] = [];
  for (const {start,end} of candidates) {
    if (chosen.some(c => start < c.end && end > c.start)) continue;
    chosen.push({start,end});
    if (chosen.length === 5) break;
  }
  return chosen;
}
