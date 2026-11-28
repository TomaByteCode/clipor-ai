export type Ratio = '9:16' | '1:1' | '16:9';

export interface CropSettings {
  ratio: Ratio;
  /** Horizontal crop offset in [-1, 1] (0 = centered). */
  x: number;
  /** Vertical crop offset in [-1, 1] (0 = centered). */
  y: number;
  /** Zoom multiplier in [1, 3]. */
  zoom: number;
}

export interface ClipSelection {
  id: number;
  start: number;
  end: number;
  crop: CropSettings;
}

export interface TranscriptChunk {
  text: string;
  start: number;
  end: number | null;
}

export interface TranscriptResult {
  text: string;
  chunks: TranscriptChunk[];
  device: 'webgpu' | 'wasm';
}

