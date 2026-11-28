import { clamp } from './time';
import type { CropSettings, Ratio } from '../types';

export const DEFAULT_CROP: CropSettings = {
  ratio: '9:16',
  x: 0,
  y: 0,
  zoom: 1,
};

export function ratioValue(ratio: Ratio): number {
  if (ratio === '9:16') return 9 / 16;
  if (ratio === '1:1') return 1;
  return 16 / 9;
}

export function canvasDimensions(ratio: Ratio): { width: number; height: number } {
  if (ratio === '9:16') return { width: 270, height: 480 };
  if (ratio === '1:1') return { width: 360, height: 360 };
  return { width: 480, height: 270 };
}

export interface SourceRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  maxOffsetX: number;
  maxOffsetY: number;
}

/** Compute the source rectangle in video pixel coordinates for a given crop. */
export function computeCropRect(
  videoWidth: number,
  videoHeight: number,
  crop: CropSettings,
): SourceRect {
  const vw = Math.max(1, videoWidth);
  const vh = Math.max(1, videoHeight);
  const va = vw / vh;
  const ta = ratioValue(crop.ratio);
  const zoom = clamp(crop.zoom, 1, 3);

  let sw: number;
  let sh: number;
  if (va > ta) {
    sh = vh / zoom;
    sw = sh * ta;
  } else {
    sw = vw / zoom;
    sh = sw / ta;
  }

  const maxOffsetX = Math.max(0, (vw - sw) / 2);
  const maxOffsetY = Math.max(0, (vh - sh) / 2);
  const cx = vw / 2 + clamp(crop.x, -1, 1) * maxOffsetX;
  const cy = vh / 2 + clamp(crop.y, -1, 1) * maxOffsetY;

  return {
    sx: cx - sw / 2,
    sy: cy - sh / 2,
    sw,
    sh,
    maxOffsetX,
    maxOffsetY,
  };
}
