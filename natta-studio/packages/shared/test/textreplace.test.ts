import { describe, expect, it } from 'vitest';
import { buildTextReplacement, imageRectToDocMm, ptToMm, type TextLayer, type ShapeLayer } from '../src';

const img = { x: 10, y: 20, width: 240, height: 100, crop: null, naturalWidth: 480, naturalHeight: 200, flipX: false, flipY: false };

describe('replace text in an image with real text', () => {
  it('maps image pixels to page millimetres (crop and flips)', () => {
    expect(imageRectToDocMm(img, { x: 48, y: 20, width: 96, height: 40 })).toEqual({ x: 34, y: 30, width: 48, height: 20 });
    const cropped = { ...img, crop: { x: 240, y: 0, width: 240, height: 200 }, width: 120 };
    expect(imageRectToDocMm(cropped, { x: 240, y: 0, width: 24, height: 20 })).toEqual({ x: 10, y: 20, width: 12, height: 10 });
    expect(imageRectToDocMm({ ...img, flipX: true }, { x: 0, y: 0, width: 48, height: 20 })).toEqual({ x: 10 + 240 - 24, y: 20, width: 24, height: 10 });
  });

  it('sizes the text to the original ink box, keeps the exact text, optional cover box', () => {
    const layers = buildTextReplacement({
      image: img,
      ink: { x: 100, y: 50, width: 200, height: 40 }, // → 100×20 มม.
      text: 'TEL 081-234-5678',
      textColor: '#FFFFFF',
      backgroundColor: '#0E3C8C',
      fontFamily: 'Sarabun',
      fontWeight: 700,
      measure: { widthEm: 8, heightEm: 0.8 },
      cover: true,
    });
    expect(layers).toHaveLength(2);
    const [shape, text] = layers as [ShapeLayer, TextLayer];
    expect(shape.fill).toBe('#0E3C8C');
    expect(text.text).toBe('TEL 081-234-5678');
    expect(text.fill).toBe('#FFFFFF');
    // กว้าง 100/8 = 12.5 มม., สูง 20/0.8 = 25 มม. → ใช้ 12.5 มม.
    expect(ptToMm(text.fontSize)).toBeCloseTo(12.5, 1);
    // อยู่กึ่งกลางกรอบเดิม (60+50, 45+10)
    expect(text.x + text.width / 2).toBeCloseTo(110, 5);
    expect(text.y + text.height / 2).toBeCloseTo(55, 5);
    // ไม่ทับพื้น → มีแต่ข้อความ
    expect(buildTextReplacement({ ...(layers && { image: img, ink: { x: 0, y: 0, width: 10, height: 10 }, text: 'ก', textColor: '#000000', backgroundColor: '#FFFFFF', fontFamily: 'Sarabun', fontWeight: 400, measure: { widthEm: 1, heightEm: 1 } }), cover: false })).toHaveLength(1);
  });
});
