import { describe, expect, it } from 'vitest';
import { createEmptyDocument } from '@natta/shared';
import { browserCanStitch, exportPixelInfo } from '../src/editor/export';

describe('export sizing', () => {
  it('computes pixel size and tile count from mm + DPI (with and without bleed)', () => {
    const doc = createEmptyDocument('ไวนิล', 2400, 1200);
    doc.bleedMm = 5;
    const a = exportPixelInfo(doc, 72, false);
    expect([a.width, a.height]).toEqual([Math.round((2400 / 25.4) * 72), Math.round((1200 / 25.4) * 72)]);
    const b = exportPixelInfo(doc, 72, true);
    expect(b.width).toBe(Math.round((2410 / 25.4) * 72));
    expect(b.tiles).toBe(Math.ceil(b.width / 4096) * Math.ceil(b.height / 4096));
    const big = exportPixelInfo(doc, 300, true);
    expect(big.tiles).toBeGreaterThan(1);
    expect(big.megapixels).toBeCloseTo((big.width * big.height) / 1e6, 5);
  });

  it('knows browser canvas limits', () => {
    expect(browserCanStitch(16384, 12000)).toBe(true);
    expect(browserCanStitch(16385, 100)).toBe(false);
    expect(browserCanStitch(16000, 16000)).toBe(false); // 256 MP > 200 MP
  });
});
