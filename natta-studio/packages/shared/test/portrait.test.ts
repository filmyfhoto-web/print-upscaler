import { describe, expect, it } from 'vitest';
import { alphaBounds, backgroundFill, buildPortraitDocument, isDarkFill, parseDocument, PORTRAIT_MODES, PORTRAIT_SIZES, portraitMode, BACKGROUND_PRESETS, FRAME_PRESETS } from '../src';

const person = { src: 'asset:p1', naturalWidth: 1000, naturalHeight: 1500, crop: { x: 100, y: 200, width: 800, height: 1300 } };

describe('portrait composer', () => {
  it('mode defaults point at real presets', () => {
    for (const m of PORTRAIT_MODES) {
      expect(PORTRAIT_SIZES.some((s) => s.id === m.sizeId)).toBe(true);
      expect(BACKGROUND_PRESETS.some((b) => b.id === m.backgroundId)).toBe(true);
      if (m.frameId) expect(FRAME_PRESETS.some((f) => f.id === m.frameId)).toBe(true);
    }
  });
  it('builds a valid document: person keeps original pixels, fits inside, texts exact', () => {
    const m = portraitMode('graduation');
    const size = PORTRAIT_SIZES.find((s) => s.id === m.sizeId)!;
    const doc = parseDocument(buildPortraitDocument({ mode: 'graduation', name: 'test', widthMm: size.widthMm, heightMm: size.heightMm, person, background: backgroundFill(m.backgroundId), frameId: m.frameId, lines: ['นายสมชาย ใจดี', '', ' วิศวกรรมศาสตรบัณฑิต '], outfit: { src: 'asset:o1', naturalWidth: 600, naturalHeight: 500 } }));
    const p = doc.layers.find((l) => l.type === 'image' && l.role === 'photo')!;
    expect(p.type === 'image' && p.preserveOriginal).toBe(true);
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x + p.width).toBeLessThanOrEqual(size.widthMm + 1e-6);
    expect(p.width / p.height).toBeCloseTo(800 / 1300, 5);
    const texts = doc.layers.filter((l) => l.type === 'text').map((l) => (l.type === 'text' ? l.text : ''));
    expect(texts).toEqual(['นายสมชาย ใจดี', 'วิศวกรรมศาสตรบัณฑิต']);
    expect(doc.requiredTexts).toEqual(texts);
    const outfit = doc.layers.find((l) => l.name.startsWith('ชุด'))!;
    expect(outfit.type === 'image' && outfit.preserveOriginal).toBe(false);
    // ข้อความอยู่ใต้ภาพบุคคล ไม่ทับกัน
    const firstText = doc.layers.find((l) => l.type === 'text')!;
    expect(p.y + p.height).toBeLessThanOrEqual(firstText.y + 1e-6);
    // ฉากเข้ม → ตัวหนังสือขาว
    expect(firstText.type === 'text' && firstText.fill).toBe('#FFFFFF');
  });
  it('no texts → person uses the full height; dark detection; alpha bounds', () => {
    const doc = buildPortraitDocument({ mode: 'outfit', name: 't', widthMm: 100, heightMm: 150, person, background: '#FFFFFF', frameId: null, lines: [] });
    expect(doc.layers.filter((l) => l.type === 'text')).toHaveLength(0);
    expect(isDarkFill('#102A43')).toBe(true);
    expect(isDarkFill('#FFFFFF')).toBe(false);
    const data = new Uint8ClampedArray(4 * 5 * 4);
    data[(2 * 5 + 1) * 4 + 3] = 255;
    data[(3 * 5 + 3) * 4 + 3] = 255;
    expect(alphaBounds(data, 5, 4)).toEqual({ x: 1, y: 2, width: 3, height: 2 });
    expect(alphaBounds(new Uint8ClampedArray(16), 2, 2)).toBeNull();
  });
});
