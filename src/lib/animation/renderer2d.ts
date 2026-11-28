import { clamp } from '../time.ts';
import type { Ratio } from '../../types.ts';
import type {
  AnimatedVisual,
  CompiledTimeline,
  RenderScene,
  SceneRenderer,
} from './types.ts';

export function animationCanvasSize(ratio: Ratio): { width: number; height: number } {
  if (ratio === '9:16') return { width: 360, height: 640 };
  if (ratio === '1:1') return { width: 480, height: 480 };
  return { width: 640, height: 360 };
}

function easeOutCubic(t: number): number {
  const p = clamp(t, 0, 1);
  return 1 - Math.pow(1 - p, 3);
}

function easeInOutSine(t: number): number {
  const p = clamp(t, 0, 1);
  return -(Math.cos(Math.PI * p) - 1) / 2;
}

function drawVisualShape(
  ctx: CanvasRenderingContext2D,
  visual: AnimatedVisual,
  r: number,
  localTime: number,
): void {
  ctx.fillStyle = visual.color;
  ctx.strokeStyle = visual.color;
  ctx.lineWidth = Math.max(2, r * 0.08);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (visual.kind) {
    case 'globe': {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.globalAlpha *= 0.25;
      ctx.fill();
      ctx.globalAlpha /= 0.25;
      ctx.stroke();
      // Latitude & longitude arcs
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.5, r, 0, 0, Math.PI * 2);
      ctx.moveTo(-r, 0);
      ctx.lineTo(r, 0);
      ctx.moveTo(-r * 0.85, -r * 0.45);
      ctx.lineTo(r * 0.85, -r * 0.45);
      ctx.moveTo(-r * 0.85, r * 0.45);
      ctx.lineTo(r * 0.85, r * 0.45);
      ctx.stroke();
      break;
    }
    case 'sun': {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7);
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        ctx.stroke();
      }
      break;
    }
    case 'cloud': {
      ctx.beginPath();
      ctx.arc(-r * 0.4, r * 0.1, r * 0.42, 0, Math.PI * 2);
      ctx.arc(0, -r * 0.12, r * 0.52, 0, Math.PI * 2);
      ctx.arc(r * 0.45, r * 0.1, r * 0.38, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'wave': {
      for (let row = -1; row <= 1; row++) {
        ctx.beginPath();
        const yOff = row * r * 0.42;
        for (let x = -r; x <= r; x += 6) {
          const y = yOff + Math.sin((x / r) * Math.PI * 2 + localTime * 4 + row) * (r * 0.16);
          if (x === -r) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      break;
    }
    case 'arrow': {
      ctx.beginPath();
      ctx.moveTo(-r, 0);
      ctx.lineTo(r * 0.7, 0);
      ctx.moveTo(r * 0.25, -r * 0.45);
      ctx.lineTo(r * 0.8, 0);
      ctx.lineTo(r * 0.25, r * 0.45);
      ctx.stroke();
      break;
    }
    case 'chart': {
      const bars = [0.45, 0.75, 0.6, 1.0];
      const bw = (r * 1.6) / bars.length;
      bars.forEach((h, i) => {
        const bh = h * r * 1.4;
        const bx = -r * 0.8 + i * bw + bw * 0.15;
        ctx.fillRect(bx, r * 0.7 - bh, bw * 0.7, bh);
      });
      break;
    }
    case 'star': {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? r : r * 0.45;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'person': {
      ctx.beginPath();
      ctx.arc(0, -r * 0.42, r * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, r * 0.62, r * 0.62, Math.PI, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'gear': {
      for (let i = 0; i < 8; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 4);
        ctx.fillRect(-r * 0.14, -r, r * 0.28, r * 0.34);
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'rocket': {
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(r * 0.55, -r * 0.2, r * 0.35, r * 0.65);
      ctx.lineTo(-r * 0.35, r * 0.65);
      ctx.quadraticCurveTo(-r * 0.55, -r * 0.2, 0, -r);
      ctx.fill();
      // Fins
      ctx.beginPath();
      ctx.moveTo(-r * 0.35, r * 0.25);
      ctx.lineTo(-r * 0.72, r * 0.75);
      ctx.lineTo(-r * 0.25, r * 0.65);
      ctx.moveTo(r * 0.35, r * 0.25);
      ctx.lineTo(r * 0.72, r * 0.75);
      ctx.lineTo(r * 0.25, r * 0.65);
      ctx.fill();
      break;
    }
    case 'leaf': {
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(r * 0.9, -r * 0.1, 0, r);
      ctx.quadraticCurveTo(-r * 0.9, -r * 0.1, 0, -r);
      ctx.fill();
      break;
    }
    case 'rect': {
      const s = r * 1.5;
      ctx.beginPath();
      ctx.roundRect(-s / 2, -s * 0.38, s, s * 0.76, r * 0.2);
      ctx.fill();
      break;
    }
    case 'triangle': {
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.9, r * 0.75);
      ctx.lineTo(-r * 0.9, r * 0.75);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'diamond': {
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.75, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.75, 0);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'circle':
    default: {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        lines.push(rest.length > 42 ? `${rest.slice(0, 40)}…` : rest);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function drawScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scene: RenderScene,
  localTime: number,
  captionsEnabled: boolean,
  alpha: number,
  offsetX: number,
  scaleOverride: number,
): void {
  const progress = clamp(localTime / Math.max(0.01, scene.duration), 0, 1);
  const minDim = Math.min(width, height);

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.translate(width / 2 + offsetX, height / 2);
  ctx.scale(scaleOverride, scaleOverride);
  ctx.translate(-width / 2, -height / 2);

  // 1. Animated gradient background
  const grad = ctx.createLinearGradient(0, 0, width * 0.3, height);
  grad.addColorStop(0, scene.bgTop);
  grad.addColorStop(1, scene.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle moving ambient circles in background
  ctx.save();
  ctx.fillStyle = scene.accent;
  for (let i = 0; i < 4; i++) {
    const bx = ((i * 0.29 + 0.12 + Math.sin(localTime * 0.5 + i) * 0.04) % 1) * width;
    const by = ((i * 0.24 + 0.15 + Math.cos(localTime * 0.4 + i) * 0.04) % 1) * height;
    ctx.globalAlpha = clamp(alpha, 0, 1) * 0.08;
    ctx.beginPath();
    ctx.arc(bx, by, minDim * (0.14 + (i % 2) * 0.08), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 2. Top scene badge + description header
  const headerFade = easeOutCubic(localTime / 0.35);
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1) * headerFade;
  const pad = width * 0.06;
  ctx.font = `700 ${Math.round(minDim * 0.036)}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = scene.accent;
  ctx.fillText(`SCENE ${scene.index + 1}`, pad, height * 0.075);

  if (scene.description) {
    ctx.font = `600 ${Math.round(minDim * 0.042)}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = 'rgba(232, 234, 240, 0.92)';
    const descLines = wrapLines(ctx, scene.description, width - pad * 2, 2);
    descLines.forEach((line, idx) => {
      ctx.fillText(line, pad, height * 0.12 + idx * (minDim * 0.056));
    });
  }
  ctx.restore();

  // 3. Animated visual objects
  scene.visuals.forEach((visual, idx) => {
    const enterT = easeOutCubic((localTime - visual.enterDelay) / 0.45);
    const exitT =
      scene.duration - localTime < 0.3
        ? clamp((scene.duration - localTime) / 0.3, 0, 1)
        : 1;
    let vAlpha = enterT * exitT;
    let dx = 0;
    let dy = 0;
    let rot = 0;
    let scl = 0.65 + 0.35 * enterT;

    for (const m of visual.motions) {
      if (m === 'slide') {
        dx += (easeInOutSine(progress) - 0.5) * width * 0.16 * (idx % 2 === 0 ? 1 : -1);
      } else if (m === 'rotate') {
        rot += localTime * 0.9 * (idx % 2 === 0 ? 1 : -1);
      } else if (m === 'scale') {
        scl *= 0.9 + 0.18 * Math.sin(localTime * 2.5 + idx);
      } else if (m === 'bounce') {
        dy += -Math.abs(Math.sin(localTime * 3 + idx)) * minDim * 0.07;
      } else if (m === 'float') {
        dy += Math.sin(localTime * 2 + idx * 1.4) * minDim * 0.035;
      } else if (m === 'fade') {
        vAlpha *= 0.78 + 0.22 * Math.sin(localTime * 2.2 + idx);
      }
    }

    const cx = visual.x * width + dx;
    const cy = visual.y * height + dy;
    const r = visual.size * minDim;

    ctx.save();
    ctx.globalAlpha = clamp(alpha * vAlpha, 0, 1);
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(scl, scl);
    drawVisualShape(ctx, visual, r, localTime);
    ctx.restore();

    // Object label pill below shape
    ctx.save();
    ctx.globalAlpha = clamp(alpha * vAlpha * 0.9, 0, 1);
    const fontSize = Math.round(minDim * 0.033);
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
    const shortLabel = visual.label.length > 18 ? `${visual.label.slice(0, 16)}…` : visual.label;
    const tw = ctx.measureText(shortLabel).width;
    const pillPadX = Math.round(minDim * 0.044);
    const pillPadY = Math.round(minDim * 0.028);
    const pillW = tw + pillPadX;
    const pillH = fontSize + pillPadY;
    const py = cy + r * 1.05;
    ctx.fillStyle = 'rgba(11, 13, 18, 0.72)';
    ctx.beginPath();
    ctx.roundRect(cx - pillW / 2, py, pillW, pillH, 999);
    ctx.fill();
    ctx.fillStyle = '#e8eaf0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(shortLabel, cx, py + pillH / 2);
    ctx.restore();
  });

  // 4. Captions bar (when enabled and caption present)
  if (captionsEnabled && scene.caption) {
    const capFade = easeOutCubic((localTime - 0.1) / 0.3);
    ctx.save();
    ctx.globalAlpha = clamp(alpha * capFade, 0, 1);
    const fontSize = Math.round(minDim * 0.048);
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
    const maxW = width * 0.84;
    const lines = wrapLines(ctx, scene.caption, maxW, 3);
    const lineH = fontSize * 1.3;
    const padY = Math.round(minDim * 0.03);
    const boxH = lines.length * lineH + padY * 2;
    const boxW = width * 0.9;
    const bx = (width - boxW) / 2;
    const by = height * 0.88 - boxH;

    ctx.fillStyle = 'rgba(11, 13, 18, 0.82)';
    ctx.strokeStyle = scene.accent;
    ctx.lineWidth = Math.max(2, Math.round(minDim * 0.0055));
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, Math.round(minDim * 0.033));
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, idx) => {
      ctx.fillText(line, width / 2, by + padY + lineH * (idx + 0.5));
    });
    ctx.restore();
  }

  ctx.restore();
}

export class Canvas2DRenderer implements SceneRenderer {
  readonly mode = '2D' as const;

  renderFrame(
    canvas: HTMLCanvasElement,
    timeline: CompiledTimeline,
    time: number,
    options?: { hideProgressBar?: boolean },
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = canvas;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#0b0d12';
    ctx.fillRect(0, 0, width, height);

    if (timeline.scenes.length === 0 || timeline.totalDuration <= 0) {
      ctx.fillStyle = '#8b93a7';
      ctx.font = `600 ${Math.round(Math.min(width, height) * 0.045)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Add or generate scenes to preview', width / 2, height / 2);
      return;
    }

    const t = clamp(time, 0, timeline.totalDuration);
    let idx = timeline.scenes.findIndex((s) => t < s.end);
    if (idx === -1) idx = timeline.scenes.length - 1;

    const current = timeline.scenes[idx];
    const localTime = t - current.start;
    const prev = idx > 0 ? timeline.scenes[idx - 1] : null;

    if (prev && localTime < current.transitionDuration && current.transitionDuration > 0) {
      const p = easeOutCubic(localTime / current.transitionDuration);
      if (current.transition === 'slide-left') {
        drawScene(ctx, width, height, prev, prev.duration, timeline.captionsEnabled, 1 - p * 0.3, -p * width, 1);
        drawScene(ctx, width, height, current, localTime, timeline.captionsEnabled, 1, (1 - p) * width, 1);
      } else if (current.transition === 'zoom-in') {
        drawScene(ctx, width, height, prev, prev.duration, timeline.captionsEnabled, 1 - p, 0, 1 + p * 0.12);
        drawScene(ctx, width, height, current, localTime, timeline.captionsEnabled, p, 0, 0.92 + p * 0.08);
      } else {
        drawScene(ctx, width, height, prev, prev.duration, timeline.captionsEnabled, 1 - p, 0, 1);
        drawScene(ctx, width, height, current, localTime, timeline.captionsEnabled, p, 0, 1);
      }
    } else {
      drawScene(ctx, width, height, current, localTime, timeline.captionsEnabled, 1, 0, 1);
    }

    if (!options?.hideProgressBar) {
      // Bottom progress bar inside interactive preview canvas
      ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.fillRect(0, height - 4, width, 4);
      ctx.fillStyle = current.accent;
      ctx.fillRect(0, height - 4, width * (t / timeline.totalDuration), 4);
    }
  }
}

export const canvas2DRenderer = new Canvas2DRenderer();
