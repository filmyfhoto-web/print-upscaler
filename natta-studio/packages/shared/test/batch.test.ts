import { describe, expect, it } from 'vitest';
import { BATCH_DEFAULTS, batchFileName, batchOps, batchWarnings, fitMaxSide } from '../src';

describe('batch processing plan', () => {
  it('builds engine ops in a fixed order (bg removal after upscale)', () => {
    expect(batchOps(BATCH_DEFAULTS)).toEqual([]);
    const ops = batchOps({ ...BATCH_DEFAULTS, autoLevels: true, denoise: 2, enlarge: 'x4', aiStrength: 0.7, removeBg: 'ai' });
    expect(ops.map((o) => o.op)).toEqual(['autoLevels', 'denoise', 'upscaleAi', 'removeBackgroundAi']);
    expect(ops[2]).toEqual({ op: 'upscaleAi', scale: 4, strength: 0.7 });
    expect(batchOps({ ...BATCH_DEFAULTS, enlarge: 'x2', skinSmooth: true, removeBg: 'ai' }).map((o) => o.op)).toEqual(['upscaleAi', 'smoothSkin', 'removeBackgroundAi']);
    expect(batchOps({ ...BATCH_DEFAULTS, enlarge: 'sharpen' })[0]).toEqual({ op: 'upscaleAi', scale: 1, strength: 1 });
    expect(batchOps({ ...BATCH_DEFAULTS, removeBg: 'color' })[0]!.op).toBe('removeBackgroundColor');
  });

  it('only shrinks, never enlarges, when fitting a max side', () => {
    expect(fitMaxSide(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(fitMaxSide(800, 600, 2000)).toEqual({ width: 800, height: 600 });
    expect(fitMaxSide(800, 600, 0)).toEqual({ width: 800, height: 600 });
  });

  it('makes unique safe file names', () => {
    const used = new Set<string>();
    expect(batchFileName('รูป/ลูกค้า:1.jpeg', { format: 'png', suffix: '-natta' }, used)).toBe('รูป_ลูกค้า_1-natta.png');
    expect(batchFileName('a.png', { format: 'jpg', suffix: '' }, used)).toBe('a.jpg');
    expect(batchFileName('A.webp', { format: 'jpg', suffix: '' }, used)).toBe('A-2.jpg');
  });

  it('warns about conflicting settings', () => {
    expect(batchWarnings({ ...BATCH_DEFAULTS, removeBg: 'ai', format: 'jpg' })).toHaveLength(1);
    expect(batchWarnings(BATCH_DEFAULTS)).toEqual([]);
  });
});
