import { describe, expect, it } from 'vitest';
import { recommendUpscale } from '../src/upscale-auto';

const make = (w: number, h: number, f: (x: number, y: number) => [number, number, number]) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set([...f(x, y), 255], (y * w + x) * 4);
  return { data: d, width: w, height: h };
};
// pseudo-random but deterministic noise
const noise = (x: number, y: number) => ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1) * 30;

describe('recommendUpscale', () => {
  it('flat sign art → sign kind, colour + graphic, full AI strength', () => {
    const small = make(200, 100, (x, y) => (y < 30 ? [215, 20, 26] : x > 20 && x < 120 && y > 50 && y < 70 ? [16, 42, 67] : [255, 255, 255]));
    const r = recommendUpscale({ small, mime: 'image/png' });
    expect(r.kind).toBe('sign');
    expect(r.preserve).toBe(false);
    expect(r.strength).toBe(1);
    expect(r.tune).toMatchObject({ colour: true, graphic: true, jpeg: false });
  });

  it('textured skin-tone photo → photo kind, face preserved, no graphic mode', () => {
    // ผิวไล่โทนกว้าง ๆ + เกรนภาพละเอียด (เหมือนรูปถ่ายจริง: หลายสี ไม่มีพื้นเรียบ)
    const small = make(200, 200, (x, y) => {
      const g = noise(x, y) / 3; // ±10 เท่ากันทุกช่องสี
      return [170 + x * 0.3 + g, 120 + y * 0.2 + g, 100 + (x + y) * 0.05 + g];
    });
    const r = recommendUpscale({ small, mime: 'image/png' });
    expect(r.kind).toBe('photo');
    expect(r.preserve).toBe(true);
    expect(r.tune.graphic).toBe(false);
    expect(r.strength).toBeLessThanOrEqual(0.6);
  });

  it('detects 8×8 JPEG blocking in a photo and turns on cleanup; respects a forced kind', () => {
    const small = make(128, 128, (x, y) => [90 + noise(x, y), 120 + noise(y, x), 70 + ((x * y) % 20)]);
    // blocks: each 8×8 block a slightly different flat level → steps only at block borders
    const crop = make(128, 128, (x, y) => {
      const v = 100 + ((Math.floor(x / 8) * 7 + Math.floor(y / 8) * 13) % 18) + noise(x, y) / 15;
      return [v, v + 10, v - 10];
    });
    const r = recommendUpscale({ small, crop, mime: 'image/jpeg' });
    expect(r.stats.blockiness).toBeGreaterThan(1.25);
    expect(r.kind).toBe('photo');
    expect(r.tune.jpeg).toBe(true);
    expect(recommendUpscale({ small, crop, mime: 'image/jpeg' }, 'sign').kind).toBe('sign');
  });
});
