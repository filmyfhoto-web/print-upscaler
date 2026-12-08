import { describe, expect, it } from 'vitest';
import { TEXT_STYLE_PRESETS, textStyleValues, TextLayerSchema, captureTextStyle, savedTextStyleValues, parseSavedTextStyles } from '../src';

describe('text style presets', () => {
  it('presets produce valid text layer values that scale with font size', () => {
    expect(TEXT_STYLE_PRESETS.length).toBeGreaterThanOrEqual(45);
    expect(new Set(TEXT_STYLE_PRESETS.map((p) => p.id)).size).toBe(TEXT_STYLE_PRESETS.length);
    expect(TEXT_STYLE_PRESETS.every((p) => p.group)).toBe(true);
    expect(TEXT_STYLE_PRESETS.slice(0, 6).map((p) => p.label)).toEqual(['ทอง 3D', 'เงินโครเมียม', 'แดงทอง', 'นีออนชมพู', 'เขียวทอง', 'ขาวคลาสสิก']);
    for (const p of TEXT_STYLE_PRESETS) {
      const small = textStyleValues(p, 20);
      const big = textStyleValues(p, 200);
      const layer = TextLayerSchema.parse({ id: 't', type: 'text', text: 'สวย', x: 0, y: 0, width: 10, height: 5, fontSize: 200, fill: big.fill, strokes: big.strokes, shadow: big.shadow });
      expect(layer.strokes.length).toBe(p.strokes.length);
      // ชั้นนอกสุด (หนาสุด) มาก่อน
      for (let i = 1; i < big.strokes.length; i++) expect(big.strokes[i - 1]!.width).toBeGreaterThanOrEqual(big.strokes[i]!.width);
      if (big.strokes.length) expect(big.strokes[0]!.width).toBeCloseTo(small.strokes[0]!.width * 10, 0);
    }
  });
});

describe('saved text styles', () => {
  const layer = {
    fontFamily: 'Kanit', fontWeight: 700 as const, fontStyle: 'normal' as const, fontSize: 72, charSpacing: 50, lineHeight: 1.1,
    fill: '#FFD43B', strokes: [{ color: '#7A0E14', width: 2.54 }], shadow: { color: '#000000', blur: 0, offsetX: 1.27, offsetY: 1.27 },
  };
  it('captures as ratios and scales with font size', () => {
    const s = captureTextStyle(layer, '  ป้ายร้าน  ', 'u1');
    expect(s.label).toBe('ป้ายร้าน');
    expect(s.strokes[0]!.ratio).toBeCloseTo(0.1, 3);
    const same = savedTextStyleValues(s, 72);
    expect(same.strokes[0]!.width).toBeCloseTo(2.54, 1);
    expect(same.shadow!.offsetX).toBeCloseTo(1.27, 1);
    const big = savedTextStyleValues(s, 144);
    expect(big.strokes[0]!.width).toBeCloseTo(5.08, 1);
    expect(big).toMatchObject({ fontFamily: 'Kanit', fontWeight: 700, charSpacing: 50, lineHeight: 1.1, fill: '#FFD43B' });
  });
  it('parses stored list and drops broken entries', () => {
    const good = captureTextStyle({ ...layer, shadow: null }, 'a', 'u2');
    const list = parseSavedTextStyles([good, { id: 'x' }, 'junk']);
    expect(list).toHaveLength(1);
    expect(list[0]!.shadow).toBeNull();
    expect(parseSavedTextStyles(null)).toEqual([]);
  });
});
