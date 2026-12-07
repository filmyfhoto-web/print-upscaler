import { describe, expect, it } from 'vitest';
import { contoursBounds, contoursToPath, dieCutContours, fillHoles, morph, polygonArea, traceOutlines } from '../src';

function disc(w: number, h: number, cx: number, cy: number, r: number, a = new Uint8Array(w * h)) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) a[y * w + x] = 255;
  return a;
}

describe('diecut', () => {
  it('traces a filled square as one clockwise loop of the right area', () => {
    const w = 10;
    const m = new Uint8Array(w * w);
    for (let y = 2; y < 8; y++) for (let x = 2; x < 8; x++) m[y * w + x] = 1;
    const loops = traceOutlines(m, w, w);
    expect(loops).toHaveLength(1);
    // จุดกึ่งกลางขอบตัดมุมสี่มุม: 36 − 4×0.125
    expect(polygonArea(loops[0]!)).toBeCloseTo(35.5, 5);
  });

  it('dilates by a uniform Euclidean radius and erodes back', () => {
    const w = 61;
    const m = new Uint8Array(w * w);
    m[30 * w + 30] = 1;
    const d = morph(m, w, w, 10);
    let n = 0;
    for (const v of d) n += v;
    expect(n).toBeGreaterThan(Math.PI * 100 * 0.93);
    expect(n).toBeLessThan(Math.PI * 100 * 1.07);
    const e = morph(d, w, w, -10);
    expect(e[30 * w + 30]).toBe(1);
  });

  it('fills interior holes (die-cut follows the outside only)', () => {
    const w = 20;
    const m = new Uint8Array(w * w);
    for (let y = 3; y < 17; y++) for (let x = 3; x < 17; x++) m[y * w + x] = x < 6 || x > 13 || y < 6 || y > 13 ? 1 : 0;
    const f = fillHoles(m, w, w);
    expect(f[10 * w + 10]).toBe(1);
    expect(f[1 * w + 1]).toBe(0);
  });

  it('offsets a disc outline by the requested distance', () => {
    const w = 120;
    const a = disc(w, w, 60, 60, 30);
    const loops = dieCutContours(a, w, w, { offsetPx: 8 });
    expect(loops).toHaveLength(1);
    const b = contoursBounds(loops)!;
    expect(b.width).toBeGreaterThan(2 * 38 - 2);
    expect(b.width).toBeLessThan(2 * 38 + 2);
    expect(b.x).toBeCloseTo(60 - 38, 0);
    // ทุกจุดอยู่ห่างจากศูนย์กลาง ~38
    for (const q of loops[0]!) expect(Math.abs(Math.hypot(q.x - 60, q.y - 60) - 38)).toBeLessThan(1.2);
  });

  it('keeps separate pieces separate, or bridges them into one outline', () => {
    const w = 200;
    const h = 80;
    const a = disc(w, h, 50, 40, 20);
    disc(w, h, 120, 40, 20, a);
    expect(dieCutContours(a, w, h, { offsetPx: 5 })).toHaveLength(2);
    expect(dieCutContours(a, w, h, { offsetPx: 5, bridgePx: 20 })).toHaveLength(1);
  });

  it('ignores specks and empty images, and writes a closed SVG path', () => {
    const w = 100;
    const a = disc(w, w, 50, 50, 20);
    a[5 * w + 5] = 255;
    const loops = dieCutContours(a, w, w, { offsetPx: 4 });
    expect(loops).toHaveLength(1);
    expect(dieCutContours(new Uint8Array(w * w), w, w, { offsetPx: 4 })).toEqual([]);
    const d = contoursToPath(loops, 0.1, 1, 2);
    expect(d.startsWith('M ')).toBe(true);
    expect(d.trim().endsWith('Z')).toBe(true);
    expect(loops[0]!.length).toBeLessThan(200); // ลดจุดแล้ว
  });
});
