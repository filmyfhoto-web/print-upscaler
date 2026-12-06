import { describe, expect, it } from 'vitest';
import { buildUpscaledPrintDocument, clampUpscaleStrength, defaultUpscaleStrength, maxUpscaleStrength, planPrintUpscale, PRINT_PHOTO_SIZES, scaleForTargetDpi, upscaledSize } from '../src';

describe('upscale helpers', () => {
  it('scale to reach a target DPI, rounded up and capped at ×4', () => {
    expect(scaleForTargetDpi(150, 300)).toBe(2);
    expect(scaleForTargetDpi(120, 300)).toBe(2.5);
    expect(scaleForTargetDpi(101, 300)).toBe(3); // 2.97 → 3.0
    expect(scaleForTargetDpi(40, 300)).toBe(4);
    expect(scaleForTargetDpi(300, 300)).toBe(1);
    expect(scaleForTargetDpi(0, 300)).toBe(1);
  });

  it('caps AI strength for photos marked "keep original person"', () => {
    expect(maxUpscaleStrength(true)).toBe(0.6);
    expect(clampUpscaleStrength(1, true)).toBe(0.6);
    expect(clampUpscaleStrength(1, false)).toBe(1);
    expect(clampUpscaleStrength(-1, false)).toBe(0);
    expect(defaultUpscaleStrength(true)).toBeLessThanOrEqual(maxUpscaleStrength(true));
  });

  it('output size', () => {
    expect(upscaledSize(333, 500, 2.5)).toEqual({ width: 833, height: 1250 });
  });
});

describe('upscale for print', () => {
  const a4 = PRINT_PHOTO_SIZES.find((p) => p.id === 'a4')!;

  it('orients the paper to the photo and computes DPI before/after', () => {
    // ภาพแนวตั้ง 1000×1500 บน A4 แบบเต็มกระดาษ: ด้านกว้างกำหนด 1000 px / 210 มม. ≈ 121 DPI
    const p = planPrintUpscale(1000, 1500, a4, 300, 'cover');
    expect([p.paperWidthMm, p.paperHeightMm]).toEqual([210, 297]);
    expect(Math.round(p.dpiBefore)).toBe(121);
    expect(p.scale).toBe(2.5);
    expect(p.dpiAfter).toBeGreaterThanOrEqual(300);
    // ภาพแนวนอน → กระดาษแนวนอน
    const l = planPrintUpscale(1500, 1000, a4, 300, 'cover');
    expect([l.paperWidthMm, l.paperHeightMm]).toEqual([297, 210]);
    // contain ใช้ด้านที่จำกัดกว่า: 1500 px / 297 มม. ≈ 128 DPI
    expect(Math.round(planPrintUpscale(1000, 1500, a4, 300, 'contain').dpiBefore)).toBe(128);
  });

  it('caps the scale at ×4 and reports the DPI actually reached', () => {
    const p = planPrintUpscale(300, 400, PRINT_PHOTO_SIZES.find((s) => s.id === '16x20')!, 300, 'cover');
    expect(p.scaleNeeded).toBeGreaterThan(4);
    expect(p.scale).toBe(4);
    expect(p.dpiAfter).toBeLessThan(300);
    expect(planPrintUpscale(4000, 6000, PRINT_PHOTO_SIZES[0]!, 300, 'cover').scale).toBe(1);
  });

  it('builds a full-page document: cover crops the centre to the paper aspect', () => {
    const doc = buildUpscaledPrintDocument({ name: 'ภาพ', src: 'asset:x', naturalWidth: 2000, naturalHeight: 2000, paperWidthMm: 210, paperHeightMm: 297, dpi: 300, fit: 'cover', preserveOriginal: true });
    expect([doc.size.widthMm, doc.size.heightMm, doc.size.dpi]).toEqual([210, 297, 300]);
    const img = doc.layers[0]!;
    expect(img.type).toBe('image');
    if (img.type !== 'image') return;
    expect([img.x, img.y, img.width, img.height]).toEqual([0, 0, 210, 297]);
    expect(img.crop!.height).toBe(2000);
    expect(img.crop!.width / img.crop!.height).toBeCloseTo(210 / 297, 2);
    expect(img.crop!.x).toBe(Math.round((2000 - img.crop!.width) / 2));
    expect(img.preserveOriginal).toBe(true);
  });

  it('contain keeps the whole photo centred', () => {
    const doc = buildUpscaledPrintDocument({ name: 'ภาพ', src: 'asset:x', naturalWidth: 2000, naturalHeight: 2000, paperWidthMm: 210, paperHeightMm: 297, dpi: 300, fit: 'contain', preserveOriginal: false });
    const img = doc.layers[0]!;
    if (img.type !== 'image') throw new Error('not image');
    expect(img.crop).toBeNull();
    expect([img.width, img.height]).toEqual([210, 210]);
    expect(img.y).toBeCloseTo((297 - 210) / 2, 5);
  });
});
