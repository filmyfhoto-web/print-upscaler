import { describe, expect, it } from 'vitest';
import { BACKGROUND_PRESETS, FRAME_PRESETS, FillSchema, buildFrame, createEmptyDocument, fillToCss, parseDocument, ringPath } from '../src';

describe('asset libraries', () => {
  it('builds every frame as valid vector layers inside the page (or bleed)', () => {
    for (const p of FRAME_PRESETS) {
      for (const [w, h] of [
        [210, 297],
        [600, 400],
      ] as const) {
        const doc = createEmptyDocument('t', w, h, 300, 3);
        doc.layers = buildFrame(p, w, h);
        const d = parseDocument(doc);
        expect(d.layers.length, p.id).toBeGreaterThan(0);
        for (const l of d.layers) {
          expect(l.role).toBe('frame');
          expect(l.type).toBe('shape');
          expect(l.x).toBeGreaterThanOrEqual(-1e-6);
          expect(l.y).toBeGreaterThanOrEqual(-1e-6);
          expect(l.x + l.width).toBeLessThanOrEqual(w + 1e-6);
          expect(l.y + l.height).toBeLessThanOrEqual(h + 1e-6);
        }
      }
      const withBleed = buildFrame(p, 100, 150, 3, true);
      expect(Math.min(...withBleed.map((l) => l.x))).toBeGreaterThanOrEqual(-3 - 1e-6);
    }
  });

  it('cuts a hole in ring frames (outer clockwise, inner counter-clockwise)', () => {
    const d = ringPath(100, 50, [5, 5, 10, 5]);
    expect(d.match(/M /g)).toHaveLength(2);
    expect(d).toContain('M 5 5 L 5 40 L 95 40 L 95 5 Z');
  });

  it('has valid background fills and CSS previews', () => {
    const ids = new Set<string>();
    for (const b of BACKGROUND_PRESETS) {
      expect(FillSchema.safeParse(b.fill).success, b.id).toBe(true);
      expect(ids.has(b.id)).toBe(false);
      ids.add(b.id);
    }
    expect(fillToCss('#FFFFFF')).toBe('#FFFFFF');
    expect(fillToCss({ type: 'linear', angle: 90, stops: [{ offset: 0, color: '#000000' }, { offset: 1, color: '#FFFFFF' }] })).toBe('linear-gradient(180deg, #000000 0%, #FFFFFF 100%)');
  });
});
