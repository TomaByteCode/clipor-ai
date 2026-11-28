import type { Ratio } from '../../types';

export type TransitionKind = 'fade' | 'slide-left' | 'zoom-in';

export type MotionKind = 'float' | 'slide' | 'rotate' | 'scale' | 'bounce' | 'fade';

export type VisualKind =
  | 'globe'
  | 'sun'
  | 'cloud'
  | 'wave'
  | 'arrow'
  | 'chart'
  | 'star'
  | 'person'
  | 'gear'
  | 'rocket'
  | 'leaf'
  | 'circle'
  | 'rect'
  | 'triangle'
  | 'diamond';

export interface AnimatedVisual {
  label: string;
  kind: VisualKind;
  /** Normalized anchor position in [0, 1] relative to canvas width/height. */
  x: number;
  y: number;
  /** Base radius/size as a fraction of min(width, height). */
  size: number;
  color: string;
  motions: MotionKind[];
  /** Stagger delay in seconds for entrance fade/scale. */
  enterDelay: number;
}

export interface RenderScene {
  index: number;
  start: number;
  end: number;
  duration: number;
  description: string;
  caption: string;
  bgTop: string;
  bgBottom: string;
  accent: string;
  transition: TransitionKind;
  transitionDuration: number;
  visuals: AnimatedVisual[];
}

export interface CompiledTimeline {
  scenes: RenderScene[];
  totalDuration: number;
  captionsEnabled: boolean;
}

export interface RendererOptions {
  ratio: Ratio;
}

export interface RenderFrameOptions {
  hideProgressBar?: boolean;
}

/**
 * Shared renderer contract so a future 3D (WebGL/WebGPU) renderer can plug in
 * alongside the 2D Canvas renderer using the same CompiledTimeline.
 */
export interface SceneRenderer {
  readonly mode: '2D' | '3D';
  renderFrame(
    canvas: HTMLCanvasElement,
    timeline: CompiledTimeline,
    time: number,
    options?: RenderFrameOptions,
  ): void;
}
