import { describe, expect, it } from 'vitest';
import { applyColourCoeffs, colourGuidedCoeffs, edgeMask, flatPalette, smoothChroma, snapGraphicEdges } from '../src/fidelity';

const NAVY = [16, 42, 67];
const WHITE = [255, 255, 255];
const fill = (w: number, h: number, f: (x: number, y: number) => number[]) => {
  const b = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b.set(f(x, y), (y * w + x) * 3);
  return b;
};
const px = (b: Uint8Array, w: number, x: number, y: number) => [b[(y * w + x) * 3]!, b[(y * w + x) * 3 + 1]!, b[(y * w + x) * 3 + 2]!];
const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

describe('colour guided fix', () => {
  it('pulls an AI colour shift (navy turned black) back to the original colour, keeping edges', () => {
    const w = 40, h = 20;
    const orig = fill(w, h, (x) => (x < 20 ? NAVY : WHITE));
    // "AI" result ×2: navy darkened to near-black, sharp edge at x=40
    const W = 80, H = 40;
    const ai = fill(W, H, (x) => (x < 40 ? [4, 6, 10] : WHITE));
    const guide = fill(w, h, (x) => (x < 20 ? [4, 6, 10] : WHITE));
    applyColourCoeffs(ai, W, H, colourGuidedCoeffs(guide, orig, w, h), w, h);
    expect(dist(px(ai, W, 10, 20), NAVY)).toBeLessThan(4);
    expect(dist(px(ai, W, 70, 20), WHITE)).toBeLessThan(4);
  });
});

describe('graphic edge snapping', () => {
  it('finds the ink colours, sharpens a soft edge and keeps a smooth gradient untouched', () => {
    const w = 60, h = 40;
    // left: navy text bar on white with a soft 3-px edge; bottom rows: smooth grey gradient
    const lo = fill(w, h, (x, y) => {
      if (y >= 30) return [x * 4, x * 4, x * 4];
      const t = Math.min(1, Math.max(0, (x - 18) / 3));
      return NAVY.map((c, i) => Math.round(c + (WHITE[i]! - c) * t));
    });
    const pal = flatPalette(lo, w, h);
    expect(pal.some((c) => dist(c, NAVY) < 12)).toBe(true);
    expect(pal.some((c) => dist(c, WHITE) < 12)).toBe(true);
    expect(edgeMask(lo, w, h)[10 * w + 5]).toBe(0);
    const W = w * 4, H = h * 4;
    const up = fill(W, H, (X, Y) => px(lo, w, Math.min(w - 1, Math.floor(X / 4)), Math.min(h - 1, Math.floor(Y / 4))));
    // soften the edge region in the "upscaled" image (mid mixture at x≈78..81)
    const mid = NAVY.map((c, i) => Math.round((c + WHITE[i]!) / 2));
    for (let Y = 0; Y < 100; Y++) up.set(mid, (Y * W + 79) * 3);
    const before = px(up, W, 150, 130);
    snapGraphicEdges(up, W, H, pal, lo, w, h);
    const after = px(up, W, 79, 40);
    expect(Math.min(dist(after, NAVY), dist(after, WHITE))).toBeLessThan(dist(mid, NAVY));
    expect(dist(px(up, W, 20, 40), NAVY)).toBeLessThan(3);
    expect(px(up, W, 150, 130)).toEqual(before); // gradient row not posterised
  });
});

describe('smoothChroma', () => {
  it('blurs colour only — brightness of a black/white edge stays crisp', () => {
    const w = 10, h = 4;
    const img = fill(w, h, (x) => (x < 5 ? [0, 0, 0] : [255, 255, 255]));
    smoothChroma(img, w, h);
    expect(px(img, w, 4, 1)).toEqual([0, 0, 0]);
    expect(px(img, w, 5, 1)).toEqual([255, 255, 255]);
  });
});
