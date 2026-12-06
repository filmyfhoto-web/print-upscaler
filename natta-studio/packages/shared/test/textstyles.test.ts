import { describe, expect, it } from 'vitest';
import { TEXT_STYLE_PRESETS, textStyleValues, TextLayerSchema } from '../src';

describe('text style presets', () => {
  it('six presets produce valid text layer values that scale with font size', () => {
    expect(TEXT_STYLE_PRESETS.map((p) => p.label)).toEqual(['ทอง 3D', 'เงินโครเมียม', 'แดงทอง', 'นีออนชมพู', 'เขียวทอง', 'ขาวคลาสสิก']);
    for (const p of TEXT_STYLE_PRESETS) {
      const small = textStyleValues(p, 20);
      const big = textStyleValues(p, 200);
      const layer = TextLayerSchema.parse({ id: 't', type: 'text', text: 'สวย', x: 0, y: 0, width: 10, height: 5, fontSize: 200, fill: big.fill, strokes: big.strokes, shadow: big.shadow });
      expect(layer.strokes.length).toBe(p.strokes.length);
      // ชั้นนอกสุด (หนาสุด) มาก่อน
      for (let i = 1; i < big.strokes.length; i++) expect(big.strokes[i - 1]!.width).toBeGreaterThanOrEqual(big.strokes[i]!.width);
      expect(big.strokes[0]!.width).toBeCloseTo(small.strokes[0]!.width * 10, 0);
    }
  });
});
