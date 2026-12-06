import { describe, expect, it } from 'vitest';
import {
  SIZE_PRESETS, VINYL_BLEED_MM, VINYL_SAFE_MM, createEmptyDocument, defaultSafeMm, parseDocument, preflight, presetMargins,
} from '../src';

describe('print presets', () => {
  it('vinyl presets use 3 cm bleed and 6 cm safe area', () => {
    const vinyl = SIZE_PRESETS.filter((p) => p.id.startsWith('v'));
    expect(vinyl.length).toBeGreaterThan(3);
    for (const p of vinyl) expect(presetMargins(p)).toEqual({ bleedMm: VINYL_BLEED_MM, safeMm: VINYL_SAFE_MM });
    expect(VINYL_BLEED_MM).toBe(30);
    expect(VINYL_SAFE_MM).toBe(60);
  });
  it('other presets keep the standard margins', () => {
    const a4 = SIZE_PRESETS.find((p) => p.id === 'a4')!;
    expect(presetMargins(a4)).toEqual({ bleedMm: 3, safeMm: defaultSafeMm(210, 297) });
    const rollup = SIZE_PRESETS.find((p) => p.id === 'rollup')!;
    expect(presetMargins(rollup).bleedMm).toBe(5);
  });
  it('has sticker sheet 13×19" and memorial 12×18" at 300 DPI', () => {
    const st = SIZE_PRESETS.find((p) => p.id === 'sticker13x19')!;
    expect(st.widthMm).toBeCloseTo(330.2);
    expect(st.heightMm).toBeCloseTo(482.6);
    expect(st.defaultDpi).toBe(300);
    const m = SIZE_PRESETS.find((p) => p.id === 'p12x18')!;
    expect(m.label).toContain('หน้าศพ');
    expect(m.defaultDpi).toBe(300);
  });
  it('createEmptyDocument accepts an explicit safe area', () => {
    expect(createEmptyDocument('t', 2400, 1200, 100, 30, 60).safeMm).toBe(60);
    expect(createEmptyDocument('t', 2400, 1200, 100, 30).safeMm).toBe(defaultSafeMm(2400, 1200));
  });
});

describe('preflight text overflow', () => {
  const textAt = (x: number, y: number) =>
    parseDocument({ size: { widthMm: 1000, heightMm: 500, dpi: 100 }, layers: [{ id: 't', type: 'text', text: 'ร้านกาแฟ', x, y, width: 300, height: 80, fontSize: 100 }] }).layers[0]!;
  const run = (x: number, y: number) => {
    const d = createEmptyDocument('t', 1000, 500, 100);
    d.layers.push(textAt(x, y));
    return preflight(d, { exportDpi: 100 }).filter((i) => i.code === 'text-outside' || i.code === 'safe-zone');
  };
  it('warns when text crosses the trim edge', () => {
    const r = run(800, 100);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ code: 'text-outside', level: 'warning' });
  });
  it('errors when text is completely outside', () => {
    expect(run(1200, 100)[0]).toMatchObject({ code: 'text-outside', level: 'error' });
  });
  it('only safe-zone warning when inside trim but near the edge', () => {
    const r = run(5, 100);
    expect(r.map((i) => i.code)).toEqual(['safe-zone']);
  });
  it('no issue when well inside', () => {
    expect(run(300, 200)).toHaveLength(0);
  });
});
