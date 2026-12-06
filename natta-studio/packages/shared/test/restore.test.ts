import { describe, expect, it } from 'vitest';
import { RESTORE_DEFAULTS, restoreOps } from '../src';

describe('restoreOps', () => {
  it('orders dust removal first and AI last', () => {
    const ops = restoreOps({ ...RESTORE_DEFAULTS, grain: 1, ai: 'x2', aiStrength: 50 });
    expect(ops.map((o) => o.op)).toEqual(['removeDust', 'denoise', 'autoLevels', 'whiteBalance', 'upscaleAi']);
    expect(ops[0]).toMatchObject({ strength: 2, scratches: true });
    expect(ops[4]).toMatchObject({ scale: 2, strength: 0.5 });
  });

  it('caps AI strength for portraits and skips colour fix in black & white', () => {
    const ops = restoreOps({ ...RESTORE_DEFAULTS, bw: true, ai: 'sharpen', aiStrength: 100 });
    expect(ops.find((o) => o.op === 'whiteBalance')).toBeUndefined();
    expect(ops.find((o) => o.op === 'adjust')).toMatchObject({ saturation: 0 });
    expect(ops.find((o) => o.op === 'upscaleAi')).toMatchObject({ scale: 1, strength: 0.6 });
  });

  it('returns nothing when every option is off', () => {
    expect(restoreOps({ ...RESTORE_DEFAULTS, dust: 0, color: 0, levels: false, grain: 0, bw: false, ai: 'off' })).toEqual([]);
  });
});
