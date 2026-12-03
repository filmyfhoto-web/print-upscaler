import { Canvas, type TOptions, type CanvasOptions } from 'fabric';
import type { DesignDocument, Fill, Guide } from '@natta/shared';

export interface ArtboardInfo {
  widthMm: number;
  heightMm: number;
  bleedMm: number;
  safeMm: number;
  background: DesignDocument['background'];
  guides: Guide[];
  showGrid: boolean;
  gridMm: number;
  showBleed: boolean;
  showSafe: boolean;
  showGuides: boolean;
  /** เส้นแสดงตำแหน่ง snap ชั่วคราว */
  snapLines: Array<{ orientation: 'h' | 'v'; position: number }>;
}

/** วาดสีพื้น/ไล่สีลงบน context (หน่วย mm ภายใต้ viewport transform) */
export function paintFill(ctx: CanvasRenderingContext2D, fill: Fill, x: number, y: number, w: number, h: number): void {
  if (typeof fill === 'string') {
    ctx.fillStyle = fill;
  } else if (fill.type === 'linear') {
    const rad = (fill.angle * Math.PI) / 180;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const dx = (Math.cos(rad) * w) / 2;
    const dy = (Math.sin(rad) * h) / 2;
    const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    fill.stops.forEach((s) => g.addColorStop(s.offset, s.color));
    ctx.fillStyle = g;
  } else {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) / 2);
    fill.stops.forEach((s) => g.addColorStop(s.offset, s.color));
    ctx.fillStyle = g;
  }
  ctx.fillRect(x, y, w, h);
}

function checker(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, cell: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#E5E9EE';
  for (let i = 0; i * cell < w; i++) {
    for (let j = 0; j * cell < h; j++) {
      if ((i + j) % 2) ctx.fillRect(x + i * cell, y + j * cell, cell, cell);
    }
  }
  ctx.restore();
}

/** แคนวาสแก้ไขงาน: วาดพื้นที่งาน (artboard), ระยะตัดตก, Safe Zone, กริด และเส้นไกด์ */
export class NattaCanvas extends Canvas {
  artboard: ArtboardInfo;

  constructor(el: HTMLCanvasElement, options: TOptions<CanvasOptions>, artboard: ArtboardInfo) {
    super(el, options);
    this.artboard = artboard;
  }

  _renderBackground(ctx: CanvasRenderingContext2D): void {
    super._renderBackground(ctx);
    const a = this.artboard;
    if (!a) return;
    const v = this.viewportTransform;
    ctx.save();
    ctx.transform(v[0], v[1], v[2], v[3], v[4], v[5]);
    const b = a.bleedMm;
    // เงาของแผ่นงาน
    ctx.shadowColor = 'rgba(16,42,67,0.25)';
    ctx.shadowBlur = 12 / v[0];
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-b, -b, a.widthMm + 2 * b, a.heightMm + 2 * b);
    ctx.shadowColor = 'transparent';
    if (a.background) paintFill(ctx, a.background, -b, -b, a.widthMm + 2 * b, a.heightMm + 2 * b);
    else checker(ctx, -b, -b, a.widthMm + 2 * b, a.heightMm + 2 * b, Math.max(a.widthMm, a.heightMm) / 60);
    ctx.restore();
  }

  _renderOverlay(ctx: CanvasRenderingContext2D): void {
    super._renderOverlay(ctx);
    const a = this.artboard;
    if (!a) return;
    const v = this.viewportTransform;
    const px = 1 / v[0];
    ctx.save();
    ctx.transform(v[0], v[1], v[2], v[3], v[4], v[5]);
    ctx.lineWidth = px;

    // พื้นที่นอกงาน (pasteboard) ทับวัตถุที่ล้นออกมาให้จางลง
    const b = a.bleedMm;
    ctx.fillStyle = 'rgba(232,236,241,0.72)';
    const big = 1e6;
    ctx.beginPath();
    ctx.rect(-big, -big, 2 * big, 2 * big);
    ctx.rect(-b, a.heightMm + b, a.widthMm + 2 * b, -(a.heightMm + 2 * b));
    ctx.fill('evenodd');

    if (a.showGrid && a.gridMm > 0 && a.gridMm * v[0] >= 6) {
      ctx.strokeStyle = 'rgba(63,130,196,0.18)';
      ctx.beginPath();
      for (let x = 0; x <= a.widthMm + 1e-6; x += a.gridMm) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, a.heightMm);
      }
      for (let y = 0; y <= a.heightMm + 1e-6; y += a.gridMm) {
        ctx.moveTo(0, y);
        ctx.lineTo(a.widthMm, y);
      }
      ctx.stroke();
    }
    if (a.showBleed && b > 0) {
      // เส้นตัด (trim)
      ctx.strokeStyle = '#E03131';
      ctx.setLineDash([6 * px, 4 * px]);
      ctx.strokeRect(0, 0, a.widthMm, a.heightMm);
    }
    if (a.showSafe && a.safeMm > 0) {
      ctx.strokeStyle = '#3F82C4';
      ctx.setLineDash([3 * px, 3 * px]);
      ctx.strokeRect(a.safeMm, a.safeMm, a.widthMm - 2 * a.safeMm, a.heightMm - 2 * a.safeMm);
    }
    ctx.setLineDash([]);
    if (a.showGuides) {
      ctx.strokeStyle = '#12B886';
      ctx.beginPath();
      for (const g of a.guides) {
        if (g.orientation === 'v') {
          ctx.moveTo(g.position, -big);
          ctx.lineTo(g.position, big);
        } else {
          ctx.moveTo(-big, g.position);
          ctx.lineTo(big, g.position);
        }
      }
      ctx.stroke();
    }
    if (a.snapLines.length) {
      ctx.strokeStyle = '#F03E3E';
      ctx.beginPath();
      for (const s of a.snapLines) {
        if (s.orientation === 'v') {
          ctx.moveTo(s.position, -big);
          ctx.lineTo(s.position, big);
        } else {
          ctx.moveTo(-big, s.position);
          ctx.lineTo(big, s.position);
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }
}
