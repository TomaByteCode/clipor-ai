import type { StoryboardScene } from '../storyboard.ts';
import type {
  AnimatedVisual,
  CompiledTimeline,
  MotionKind,
  RenderScene,
  TransitionKind,
  VisualKind,
} from './types.ts';

interface Palette {
  bgTop: string;
  bgBottom: string;
  accent: string;
  colors: string[];
}

const PALETTES: { match: RegExp; palette: Palette }[] = [
  {
    match: /ocean|water|sea|wave|river|rain|ice|current|marine/i,
    palette: {
      bgTop: '#071b33',
      bgBottom: '#0e3c5c',
      accent: '#38bdf8',
      colors: ['#38bdf8', '#22d3ee', '#818cf8', '#f8fafc'],
    },
  },
  {
    match: /sun|fire|heat|warm|desert|energy|solar|volcano|sunset/i,
    palette: {
      bgTop: '#2a1215',
      bgBottom: '#5c2618',
      accent: '#fb923c',
      colors: ['#fbbf24', '#fb923c', '#f87171', '#fef08a'],
    },
  },
  {
    match: /forest|tree|leaf|plant|nature|earth|green|eco|garden/i,
    palette: {
      bgTop: '#08241d',
      bgBottom: '#134e3a',
      accent: '#34d399',
      colors: ['#34d399', '#a3e635', '#2dd4bf', '#fde047'],
    },
  },
  {
    match: /space|star|planet|rocket|galaxy|moon|cosmos|night|sky/i,
    palette: {
      bgTop: '#0b0a24',
      bgBottom: '#1e1b4b',
      accent: '#a78bfa',
      colors: ['#c084fc', '#60a5fa', '#facc15', '#f472b6'],
    },
  },
];

const FALLBACK_PALETTES: Palette[] = [
  {
    bgTop: '#111428',
    bgBottom: '#231942',
    accent: '#7c5cff',
    colors: ['#7c5cff', '#4f8cff', '#38bdf8', '#f472b6'],
  },
  {
    bgTop: '#0f1b2b',
    bgBottom: '#1b314b',
    accent: '#4f8cff',
    colors: ['#4f8cff', '#34d399', '#fbbf24', '#a78bfa'],
  },
  {
    bgTop: '#1e1326',
    bgBottom: '#351c3d',
    accent: '#e879f9',
    colors: ['#e879f9', '#60a5fa', '#fb923c', '#4ade80'],
  },
];

const TRANSITIONS: TransitionKind[] = ['fade', 'slide-left', 'zoom-in'];

function pickPalette(text: string, index: number): Palette {
  for (const entry of PALETTES) {
    if (entry.match.test(text)) return entry.palette;
  }
  return FALLBACK_PALETTES[index % FALLBACK_PALETTES.length];
}

function classifyVisual(label: string, idx: number): VisualKind {
  const t = label.toLowerCase();
  if (/globe|earth|world|planet|map/.test(t)) return 'globe';
  if (/sun|solar|light|heat|lamp/.test(t)) return 'sun';
  if (/cloud|smoke|fog|weather|storm/.test(t)) return 'cloud';
  if (/wave|ocean|water|current|river|sea|flow/.test(t)) return 'wave';
  if (/arrow|path|line|direction|vector|pointer/.test(t)) return 'arrow';
  if (/chart|graph|bar|data|stat|metric|growth/.test(t)) return 'chart';
  if (/star|spark|galaxy|shine|badge/.test(t)) return 'star';
  if (/person|human|people|user|character|speaker|host|man|woman/.test(t)) return 'person';
  if (/gear|cog|engine|machine|system|process|tech|ai|brain/.test(t)) return 'gear';
  if (/rocket|ship|launch|spacecraft|plane|jet/.test(t)) return 'rocket';
  if (/leaf|tree|plant|forest|eco|flower/.test(t)) return 'leaf';
  if (/box|card|block|building|screen|phone|rect|square/.test(t)) return 'rect';
  if (/mountain|peak|pyramid|triangle|play/.test(t)) return 'triangle';
  if (/diamond|gem|crystal/.test(t)) return 'diamond';
  const fallbacks: VisualKind[] = ['circle', 'rect', 'triangle', 'diamond'];
  return fallbacks[idx % fallbacks.length];
}

function parseMotions(animationText: string): MotionKind[] {
  const t = animationText.toLowerCase();
  const motions: MotionKind[] = [];
  if (/slide|pan|flow|move|drift|scroll|travel|glide|enter/.test(t)) motions.push('slide');
  if (/rotat|spin|orbit|turn|twirl|revolve/.test(t)) motions.push('rotate');
  if (/scale|zoom|grow|pulse|expand|shrink|pop/.test(t)) motions.push('scale');
  if (/bounce|jump|hop|bob|wave|oscillat/.test(t)) motions.push('bounce');
  if (/fade|appear|dissolve|reveal|glow/.test(t)) motions.push('fade');
  if (motions.length === 0) motions.push('float', 'fade');
  return motions;
}

function layoutSlots(count: number): { x: number; y: number; size: number }[] {
  if (count <= 1) return [{ x: 0.5, y: 0.44, size: 0.22 }];
  if (count === 2) {
    return [
      { x: 0.34, y: 0.4, size: 0.16 },
      { x: 0.66, y: 0.52, size: 0.16 },
    ];
  }
  if (count === 3) {
    return [
      { x: 0.5, y: 0.34, size: 0.15 },
      { x: 0.3, y: 0.55, size: 0.14 },
      { x: 0.7, y: 0.55, size: 0.14 },
    ];
  }
  return [
    { x: 0.32, y: 0.34, size: 0.13 },
    { x: 0.68, y: 0.34, size: 0.13 },
    { x: 0.32, y: 0.56, size: 0.13 },
    { x: 0.68, y: 0.56, size: 0.13 },
  ];
}

/**
 * Deterministically compile StoryboardScene[] into a timed RenderScene[] timeline.
 * Works identically for AI-generated and manually authored storyboards.
 */
export function compileStoryboard(
  scenes: StoryboardScene[],
  captionsEnabled: boolean,
): CompiledTimeline {
  const compiled: RenderScene[] = [];
  let cursor = 0;

  for (let i = 0; i < scenes.length; i++) {
    const src = scenes[i];
    const duration = Number.isFinite(src.duration) && src.duration > 0 ? src.duration : 5;
    const textForTheme = `${src.description} ${src.objects.join(' ')}`;
    const palette = pickPalette(textForTheme, i);
    const motions = parseMotions(src.animation);

    const rawObjects = src.objects.map((o) => o.trim()).filter(Boolean);
    const labels =
      rawObjects.length > 0
        ? rawObjects.slice(0, 4)
        : [src.description.trim().slice(0, 24) || `Scene ${i + 1}`];

    const slots = layoutSlots(labels.length);
    const visuals: AnimatedVisual[] = labels.map((label, idx) => ({
      label,
      kind: classifyVisual(label, idx),
      x: slots[idx].x,
      y: slots[idx].y,
      size: slots[idx].size,
      color: palette.colors[idx % palette.colors.length],
      motions,
      enterDelay: idx * 0.18,
    }));

    const transitionDuration = Math.min(0.5, duration * 0.25);

    compiled.push({
      index: i,
      start: cursor,
      end: cursor + duration,
      duration,
      description: src.description.trim(),
      caption: src.caption.trim(),
      bgTop: palette.bgTop,
      bgBottom: palette.bgBottom,
      accent: palette.accent,
      transition: TRANSITIONS[i % TRANSITIONS.length],
      transitionDuration,
      visuals,
    });

    cursor += duration;
  }

  return {
    scenes: compiled,
    totalDuration: cursor,
    captionsEnabled,
  };
}
