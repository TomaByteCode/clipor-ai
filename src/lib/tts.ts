import { KOKORO_SAMPLE_RATE } from './wav.ts';

export const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

export type KokoroVoiceId =
  | 'af_heart'
  | 'af_bella'
  | 'af_nicole'
  | 'af_sarah'
  | 'am_michael'
  | 'am_fenrir'
  | 'am_puck'
  | 'bf_emma'
  | 'bm_george'
  | 'bm_fable';

export interface KokoroVoiceOption {
  id: KokoroVoiceId;
  name: string;
  accent: 'US' | 'UK';
  gender: 'Female' | 'Male';
  style: string;
  lang: 'en-us' | 'en-gb';
}

export const KOKORO_VOICES: readonly KokoroVoiceOption[] = [
  { id: 'af_heart', name: 'Heart', accent: 'US', gender: 'Female', style: 'Warm & Clear', lang: 'en-us' },
  { id: 'af_bella', name: 'Bella', accent: 'US', gender: 'Female', style: 'Expressive', lang: 'en-us' },
  { id: 'af_nicole', name: 'Nicole', accent: 'US', gender: 'Female', style: 'Calm Narrator', lang: 'en-us' },
  { id: 'af_sarah', name: 'Sarah', accent: 'US', gender: 'Female', style: 'Neutral Host', lang: 'en-us' },
  { id: 'am_michael', name: 'Michael', accent: 'US', gender: 'Male', style: 'Clear Narrator', lang: 'en-us' },
  { id: 'am_fenrir', name: 'Fenrir', accent: 'US', gender: 'Male', style: 'Deep Storyteller', lang: 'en-us' },
  { id: 'am_puck', name: 'Puck', accent: 'US', gender: 'Male', style: 'Upbeat Host', lang: 'en-us' },
  { id: 'bf_emma', name: 'Emma', accent: 'UK', gender: 'Female', style: 'Documentary', lang: 'en-gb' },
  { id: 'bm_george', name: 'George', accent: 'UK', gender: 'Male', style: 'Classic Narrator', lang: 'en-gb' },
  { id: 'bm_fable', name: 'Fable', accent: 'UK', gender: 'Male', style: 'Warm Storyteller', lang: 'en-gb' },
] as const;

export const DEFAULT_VOICE_ID: KokoroVoiceId = 'af_heart';
export const MIN_TTS_SPEED = 0.5;
export const MAX_TTS_SPEED = 2.0;

export function getVoiceOption(id: string): KokoroVoiceOption {
  return KOKORO_VOICES.find((v) => v.id === id) ?? KOKORO_VOICES[0];
}

export function clampSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return 1.0;
  return Math.round(Math.min(MAX_TTS_SPEED, Math.max(MIN_TTS_SPEED, speed)) * 10) / 10;
}

function expandNumbersAndTimes(match: string): string {
  if (match.includes('.')) return match;
  if (match.includes(':')) {
    const [h, m] = match.split(':').map(Number);
    if (m === 0) return `${h} o'clock`;
    if (m < 10) return `${h} oh ${m}`;
    return `${h} ${m}`;
  }
  const year = parseInt(match.slice(0, 4), 10);
  if (year < 1100 || year % 1000 < 10) return match;
  const hi = match.slice(0, 2);
  const lo = parseInt(match.slice(2, 4), 10);
  const suffix = match.endsWith('s') ? 's' : '';
  if (year % 1000 >= 100 && year % 1000 <= 999) {
    if (lo === 0) return `${hi} hundred${suffix}`;
    if (lo < 10) return `${hi} oh ${lo}${suffix}`;
  }
  return `${hi} ${lo}${suffix}`;
}

function expandCurrency(match: string): string {
  const unit = match[0] === '$' ? 'dollar' : 'pound';
  const body = match.slice(1);
  if (Number.isNaN(Number(body))) return `${body} ${unit}s`;
  if (!body.includes('.')) {
    return `${body} ${unit}${body === '1' ? '' : 's'}`;
  }
  const [whole, centsRaw] = body.split('.');
  const cents = parseInt(centsRaw.padEnd(2, '0'), 10);
  const subUnit =
    match[0] === '$'
      ? cents === 1
        ? 'cent'
        : 'cents'
      : cents === 1
        ? 'penny'
        : 'pence';
  return `${whole} ${unit}${whole === '1' ? '' : 's'} and ${cents} ${subUnit}`;
}

function expandDecimal(match: string): string {
  const [a, b] = match.split('.');
  return `${a} point ${b.split('').join(' ')}`;
}

/** Normalize raw English script text before IPA phonemization for Kokoro-82M. */
export function normalizeForKokoro(raw: string): string {
  return raw
    .replace(/[‘’]/g, "'")
    .replace(/«/g, '“')
    .replace(/»/g, '”')
    .replace(/[“”]/g, '"')
    .replace(/\(/g, '«')
    .replace(/\)/g, '»')
    .replace(/[、，]/g, ', ')
    .replace(/。/g, '. ')
    .replace(/！/g, '! ')
    .replace(/：/g, ': ')
    .replace(/；/g, '; ')
    .replace(/？/g, '? ')
    .replace(/[^\S \n]/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/\bD[Rr]\.(?= [A-Z])/g, 'Doctor')
    .replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, 'Mister')
    .replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, 'Miss')
    .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, 'Mrs')
    .replace(/\betc\.(?! [A-Z])/gi, 'etc')
    .replace(/\b(y)eah?\b/gi, "$1e'a")
    .replace(/\d*\.\d+|\b\d{4}s?\b|(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, expandNumbersAndTimes)
    .replace(/(?<=\d),(?=\d)/g, '')
    .replace(/[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d\d?\b/gi, expandCurrency)
    .replace(/\d*\.\d+/g, expandDecimal)
    .replace(/(?<=\d)-(?=\d)/g, ' to ')
    .replace(/(?<=\d)S/g, ' S')
    .replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S")
    .replace(/(?<=X')S\b/g, 's')
    .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, (m) => m.replace(/\./g, '-'))
    .replace(/(?<=[A-Z])\.(?=[A-Z])/gi, '-')
    .trim();
}

const MAX_CHUNK_CHARS = 240;

/**
 * Split narration script into natural sentence chunks short enough to stay safely within
 * Kokoro-82M's 510-phoneme context window while enabling per-sentence progress updates.
 */
export function splitNarrationSentences(script: string): string[] {
  const cleaned = script.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const rawSentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const sentence of rawSentences) {
    if (sentence.length <= MAX_CHUNK_CHARS) {
      chunks.push(sentence);
      continue;
    }
    // Split overly long run-on sentences on clause boundaries or word boundaries.
    const clauses = sentence.split(/(?<=[,;—:])\s+/);
    let buf = '';
    for (const clause of clauses) {
      if (!buf) {
        buf = clause;
      } else if (buf.length + 1 + clause.length <= MAX_CHUNK_CHARS) {
        buf = `${buf} ${clause}`;
      } else {
        chunks.push(buf);
        buf = clause;
      }
    }
    if (buf) {
      if (buf.length <= MAX_CHUNK_CHARS) {
        chunks.push(buf);
      } else {
        const words = buf.split(' ');
        let wBuf = '';
        for (const w of words) {
          if (!wBuf) wBuf = w;
          else if (wBuf.length + 1 + w.length <= MAX_CHUNK_CHARS) wBuf = `${wBuf} ${w}`;
          else {
            chunks.push(wBuf);
            wBuf = w;
          }
        }
        if (wBuf) chunks.push(wBuf);
      }
    }
  }
  return chunks;
}

/**
 * Stitch sentence waveforms into a single contiguous mono waveform with brief natural pauses.
 */
export function concatWaveforms(
  waveforms: Float32Array[],
  sampleRate: number = KOKORO_SAMPLE_RATE,
  pauseSeconds: number = 0.12,
): { samples: Float32Array; sampleRate: number; duration: number } {
  const nonEmpty = waveforms.filter((w) => w.length > 0);
  if (nonEmpty.length === 0) {
    return { samples: new Float32Array(0), sampleRate, duration: 0 };
  }
  const pauseSamples = Math.max(0, Math.round(sampleRate * pauseSeconds));
  const totalLength =
    nonEmpty.reduce((acc, w) => acc + w.length, 0) +
    pauseSamples * Math.max(0, nonEmpty.length - 1);

  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (let i = 0; i < nonEmpty.length; i++) {
    merged.set(nonEmpty[i], offset);
    offset += nonEmpty[i].length;
    if (i < nonEmpty.length - 1) {
      offset += pauseSamples; // Float32Array is zero-initialized (silence)
    }
  }

  return {
    samples: merged,
    sampleRate,
    duration: merged.length / sampleRate,
  };
}
