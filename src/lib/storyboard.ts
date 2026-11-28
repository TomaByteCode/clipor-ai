/**
 * Pure helpers for prompting a small instruction-tuned LLM and parsing its
 * storyboard output. No model calls here, so these can be unit tested.
 */

export type VideoStyle = '2D' | '3D';

export interface StoryboardScene {
  description: string;
  duration: number;
  objects: string[];
  animation: string;
  caption: string;
}

export interface StoryboardRequest {
  prompt: string;
  style: VideoStyle;
  duration: number;
  captions: boolean;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Roughly 2.3 spoken words per second of narration. */
export function targetWordCount(duration: number): number {
  return Math.max(20, Math.round(duration * 2.3));
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function scriptLengthDistance(text: string, duration: number): number {
  return Math.abs(countWords(text) - targetWordCount(duration));
}

export function scriptLengthWarning(text: string, duration: number): string | null {
  const count = countWords(text);
  const target = targetWordCount(duration);
  if (!count) return null;
  if (count < target * 0.75) return `Narration is short: ${count} words; aim for about ${target}. Edit or regenerate before recording.`;
  if (count > target * 1.25) return `Narration is long: ${count} words; aim for about ${target}. Edit before recording.`;
  return null;
}

/** One scene per ~8 seconds, between 2 and 8 scenes. */
export function targetSceneCount(duration: number): number {
  return Math.min(8, Math.max(2, Math.round(duration / 8)));
}

export function scriptTokenBudget(duration: number): number {
  return Math.round(targetWordCount(duration) * 2.5) + 50;
}

export function storyboardTokenBudget(duration: number): number {
  return targetSceneCount(duration) * 110 + 80;
}

export function buildScriptMessages(req: StoryboardRequest): ChatMessage[] {
  const words = targetWordCount(req.duration);
  return [
    { role: 'system', content: 'Write spoken narration only. Use complete sentences. Be factual; do not invent facts.' },
    { role: 'user', content:
      `Topic: ${req.prompt.trim()}\nWrite about ${words} words of narration for a ${req.duration}-second video. Include an opening, an explanation or story, and a closing. No headings or markdown.` },
  ];
}

export function buildRevisionMessages(req: StoryboardRequest, draft: string): ChatMessage[] {
  const words = targetWordCount(req.duration);
  return [
    { role: 'system', content: 'Rewrite narration in complete spoken sentences. Output only the revised narration. Do not invent facts.' },
    { role: 'user', content: `Topic: ${req.prompt.trim()}\nDraft: ${draft}\nRewrite to about ${words} words for ${req.duration} seconds. Keep the topic and meaning, explain it clearly, and use no headings.` },
  ];
}

export function buildStoryboardMessages(req: StoryboardRequest, script: string): ChatMessage[] {
  const scenes = targetSceneCount(req.duration);
  return [
    { role: 'system', content: 'Return only a valid JSON array. Use short, concrete visual descriptions.' },
    { role: 'user', content:
      `Narration: ${script.trim()}\nMake ${scenes} ${req.style} scenes in narration order. Each scene needs description, objects, animation and caption. Use this exact format: [{"description":"A globe on screen","objects":["globe"],"animation":"slow rotation","caption":"Earth"}]. ` +
      `Return exactly ${scenes} objects, not this example. ${req.captions ? 'Use a short caption.' : 'Use an empty caption.'} No markdown. No duration field is needed.` },
  ];
}

/** Honest offline fallback: group the existing narration, without inventing visual or AI content. */
export function buildFallbackStoryboard(script: string, req: StoryboardRequest): StoryboardScene[] {
  const words = script.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const count = Math.min(words.length, targetSceneCount(req.duration));
  const result: StoryboardScene[] = [];
  for (let i = 0; i < count; i++) {
    const start = Math.floor(i * words.length / count);
    const end = Math.floor((i + 1) * words.length / count);
    const excerpt = words.slice(start, end).join(' ');
    result.push({
      description: `Plan ${req.style} visuals for: ${excerpt}`,
      duration: 0,
      objects: [],
      animation: '',
      caption: req.captions ? words.slice(start, Math.min(end, start + 8)).join(' ') : '',
    });
  }
  return fitDurations(result, req.duration).scenes;
}

/** Remove common wrappers (markdown fences, leading labels) around script text. */
export function cleanScript(raw: string): string {
  return raw
    .replace(/^\s*```[a-z]*\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .replace(/^\s*(narration|script)\s*:\s*/i, '')
    .trim()
    .replace(/^["“]|["”]$/g, '')
    .trim();
}

function extractJsonCandidate(raw: string): string | null {
  const text = raw.replace(/```(?:json)?/gi, '');
  const startArr = text.indexOf('[');
  const startObj = text.indexOf('{');
  if (startArr === -1 && startObj === -1) return null;
  const useArr = startArr !== -1 && (startObj === -1 || startArr < startObj);
  const start = useArr ? startArr : startObj;
  const end = text.lastIndexOf(useArr ? ']' : '}');
  if (end <= start) {
    // Truncated output: try closing the array after the last complete object.
    if (useArr) {
      const lastObj = text.lastIndexOf('}');
      if (lastObj > start) return `${text.slice(start, lastObj + 1)}]`;
    }
    return null;
  }
  return text.slice(start, end + 1);
}

function tryParse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    // Repair common small-model mistakes: trailing commas and smart quotes.
    const repaired = json
      .replace(/[“”]/g, '"')
      .replace(/,\s*([\]}])/g, '$1');
    try {
      return JSON.parse(repaired);
    } catch {
      return undefined;
    }
  }
}

function asString(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (Array.isArray(v)) return v.filter((x) => typeof x === 'string').join(', ').trim();
  if (typeof v === 'number') return String(v);
  return '';
}

function asStringList(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v.map((x) => asString(x)).filter((x) => x.length > 0);
  }
  if (typeof v === 'string') {
    return v.split(',').map((x) => x.trim()).filter((x) => x.length > 0);
  }
  return [];
}

function asSeconds(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = parseFloat(v);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function pick(obj: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    if (k in obj) return obj[k];
  }
  return undefined;
}

/**
 * Parse model output into scenes. Returns null if no usable scenes were found,
 * so the caller can surface an honest error instead of inventing content.
 */
export function parseStoryboard(raw: string): StoryboardScene[] | null {
  const candidate = extractJsonCandidate(raw);
  if (!candidate) return null;
  const parsed = tryParse(candidate);
  if (parsed === undefined) return null;

  let list: unknown;
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (parsed && typeof parsed === 'object') {
    list = pick(parsed as Record<string, unknown>, ['scenes', 'storyboard', 'Scenes']);
  }
  if (!Array.isArray(list)) return null;

  const scenes: StoryboardScene[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const description = asString(pick(o, ['description', 'scene', 'visual', 'visuals', 'scene_description']));
    if (!description) continue;
    scenes.push({
      description,
      duration: asSeconds(pick(o, ['duration', 'duration_s', 'seconds', 'time'])),
      objects: asStringList(pick(o, ['objects', 'visual_objects', 'elements', 'props'])),
      animation: asString(pick(o, ['animation', 'animations', 'motion', 'movement'])),
      caption: asString(pick(o, ['caption', 'captions', 'text', 'on_screen_text'])),
    });
  }
  return scenes.length > 0 ? scenes : null;
}

/**
 * Scale scene durations so they sum to the target, rounding to 0.5 s (min 1 s).
 * Returns whether any adjustment was made.
 */
export function fitDurations(
  scenes: StoryboardScene[],
  target: number,
): { scenes: StoryboardScene[]; adjusted: boolean } {
  if (scenes.length === 0) return { scenes, adjusted: false };
  const total = scenes.reduce((s, c) => s + (c.duration > 0 ? c.duration : 0), 0);
  const allValid = scenes.every((c) => c.duration > 0);
  if (allValid && Math.abs(total - target) < 0.25) {
    return { scenes, adjusted: false };
  }
  const weights = scenes.map((c) => (allValid ? c.duration : 1));
  const wSum = weights.reduce((a, b) => a + b, 0);
  const out = scenes.map((c, i) => ({
    ...c,
    duration: Math.max(1, Math.round(((weights[i] / wSum) * target) * 2) / 2),
  }));
  // Put any rounding remainder on the last scene.
  const diff = target - out.reduce((s, c) => s + c.duration, 0);
  const last = out[out.length - 1];
  last.duration = Math.max(1, Math.round((last.duration + diff) * 2) / 2);
  return { scenes: out, adjusted: true };
}
