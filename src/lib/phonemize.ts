import { phonemize } from 'phonemizer';
import { normalizeForKokoro } from './tts.ts';

const PUNCT_SPLIT = /(\s*[;:,.!?¡¿—…"«»“”(){}[\]]+\s*)+/g;

/**
 * Convert a single sentence/chunk into Kokoro-compatible IPA phonemes using eSpeak-NG WASM.
 * Isolated in its own module so the 1.3 MB eSpeak-NG WASM bundle is only loaded inside the TTS worker.
 */
export async function kokoroPhonemize(
  text: string,
  lang: 'en-us' | 'en-gb' = 'en-us',
): Promise<string> {
  const norm = normalizeForKokoro(text);
  if (!norm) return '';

  const segments: { isPunct: boolean; text: string }[] = [];
  let cursor = 0;
  for (const match of norm.matchAll(PUNCT_SPLIT)) {
    const idx = match.index ?? 0;
    if (cursor < idx) {
      segments.push({ isPunct: false, text: norm.slice(cursor, idx) });
    }
    if (match[0].length > 0) {
      segments.push({ isPunct: true, text: match[0] });
    }
    cursor = idx + match[0].length;
  }
  if (cursor < norm.length) {
    segments.push({ isPunct: false, text: norm.slice(cursor) });
  }

  const espeakLang = lang === 'en-us' ? 'en-us' : 'en';
  const parts: string[] = [];
  for (const seg of segments) {
    if (seg.isPunct) {
      parts.push(seg.text);
    } else {
      const phones = await phonemize(seg.text, espeakLang);
      parts.push(phones.join(' '));
    }
  }

  let ipa = parts
    .join('')
    .replace(/kəkˈoːɹoʊ/g, 'kˈoʊkəɹoʊ')
    .replace(/kəkˈɔːɹəʊ/g, 'kˈəʊkəɹəʊ')
    .replace(/ʲ/g, 'j')
    .replace(/r/g, 'ɹ')
    .replace(/x/g, 'k')
    .replace(/ɬ/g, 'l')
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ')
    .replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, 'z');

  if (lang === 'en-us') {
    ipa = ipa.replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di');
  }
  return ipa.trim();
}
