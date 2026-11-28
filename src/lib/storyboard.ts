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

/** One scene per ~8 seconds, between 2 and 8 scenes. */
export function targetSceneCount(duration: number): number {
  return Math.min(8, Math.max(2, Math.round(duration / 8)));
}

export function scriptTokenBudget(duration: number): number {
  return Math.round(targetWordCount(duration) * 1.8) + 40;
}

export function storyboardTokenBudget(duration: number): number {
  return targetSceneCount(duration) * 110 + 60;
}

const STYLE_HINT: Record<VideoStyle, string> = {
  '2D': 'flat 2D illustration and motion graphics (shapes, icons, characters, text, simple backgrounds)',
  '3D': '3D rendered scenes (3D models, lighting, depth, camera moves such as orbit, dolly and zoom)',
};

export function buildScriptMessages(req: StoryboardRequest): ChatMessage[] {
  const words = targetWordCount(req.duration);
  return [
    {
      role: 'system',
      content:
        'You are a scriptwriter for short explainer videos. Write clear, engaging spoken narration only.',
    },
    {
      role: 'user',
      content:
        `Write the narration script for a ${req.duration}-second ${req.style} animated video about:\n` +
        `"${req.prompt.trim()}"\n\n` +
        `Rules:\n` +
        `- About ${words} words in total.\n` +
        `- Plain spoken sentences only. No titles, no scene numbers, no stage directions, no markdown.`,
    },
  ];
}

export function buildStoryboardMessages(req: StoryboardRequest, script: string): ChatMessage[] {
  const scenes = targetSceneCount(req.duration);
  const perScene = Math.round((req.duration / scenes) * 10) / 10;
  const captionField = req.captions
    ? ', "caption": short on-screen caption text (max 8 words)'
    : '';
  return [
    {
      role: 'system',
      content:
        'You are a storyboard artist. You answer with valid JSON only, no explanations.',
    },
    {
      role: 'user',
      content:
        `Create a storyboard for a ${req.duration}-second video in ${STYLE_HINT[req.style]} style.\n\n` +
        `Narration script:\n"""\n${script.trim()}\n"""\n\n` +
        `Return a JSON array with exactly ${scenes} scene objects, in order, covering the whole script. ` +
        `Each object has: "description": what is shown on screen, "duration": seconds as a number ` +
        `(about ${perScene}, all scenes summing to ${req.duration}), "objects": array of visual objects, ` +
        `"animation": how the objects move${captionField}.\n` +
        `Output only the JSON array.`,
    },
  ];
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
