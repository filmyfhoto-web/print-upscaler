import { describe, expect, it } from 'vitest';
import { AI_UPSCALE_MAX_TOTAL, exceedsUpscaleOutput, SIGN_SIZES, SIGN_DPI_PRESETS, signSizeMm, buildUpscaledPrintDocument, clampUpscaleStrength, defaultUpscaleStrength, maxUpscaleStrength, planPrintUpscale, PRINT_PHOTO_SIZES, scaleForTargetDpi, upscaledSize } from '../src';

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

describe('upscale for signs', () => {
  it('plans a vinyl sign from a phone photo at viewing-distance DPI, beyond ×4', () => {
    const v = SIGN_SIZES.find((p) => p.id === 'vinyl-1.2x2.4')!;
    const far = SIGN_DPI_PRESETS.find((d) => d.dpi === 72)!;
    expect(far.use).toContain('ไกล');
    // โลโก้ 1200×600 px บนไวนิล 2.4×1.2 ม.: 1200 px / 2400 มม. ≈ 12.7 DPI → ต้องขยาย ≈ ×5.7
    const p = planPrintUpscale(1200, 600, v, far.dpi, 'cover', AI_UPSCALE_MAX_TOTAL);
    expect([p.paperWidthMm, p.paperHeightMm]).toEqual([2400, 1200]);
    expect(p.scale).toBe(5.7);
    expect(p.dpiAfter).toBeGreaterThanOrEqual(72);
    // แบบภาพถ่าย (สูงสุด ×4) ไม่ถึง
    expect(planPrintUpscale(1200, 600, v, far.dpi, 'cover').scale).toBe(4);
  });

  it('DPI presets match the shop\'s existing upscaler, sizes are sensible', () => {
    expect(SIGN_DPI_PRESETS.map((x) => x.dpi)).toEqual([72, 100, 150, 300]);
    for (const s of SIGN_SIZES) expect(s.widthMm).toBeGreaterThanOrEqual(600);
  });

  it('custom sign size: one side is enough when the aspect ratio is locked', () => {
    // ภาพ 300×100 กรอกกว้าง 3 ม. → สูง 1 ม.
    expect(signSizeMm({ width: 3, height: 0, unit: 'm', lock: true }, 300, 100)).toEqual({ widthMm: 3000, heightMm: 1000 });
    // กรอกแต่สูง 100 ซม. → กว้าง 300 ซม.
    expect(signSizeMm({ width: 0, height: 100, unit: 'cm', lock: true }, 300, 100)).toEqual({ widthMm: 3000, heightMm: 1000 });
    // ล็อกอยู่ ใช้ด้านกว้างเป็นหลัก ไม่สนค่าสูงที่ขัดกัน
    expect(signSizeMm({ width: 10, height: 99, unit: 'in', lock: true }, 200, 100)).toEqual({ widthMm: 254, heightMm: 127 });
    // ไม่ล็อก ใช้ทั้งสองด้าน
    expect(signSizeMm({ width: 120, height: 240, unit: 'cm', lock: false }, 300, 100)).toEqual({ widthMm: 1200, heightMm: 2400 });
    // ไม่กรอก → null (ผู้เรียกขยาย ×4)
    expect(signSizeMm({ width: 0, height: 0, unit: 'cm', lock: true }, 300, 100)).toBeNull();
  });

  it('flags outputs over the server pixel cap', () => {
    expect(exceedsUpscaleOutput(2000, 1000, 7)).toBe(false); // 98 MP
    expect(exceedsUpscaleOutput(2000, 1000, 8)).toBe(true); // 128 MP
  });
});
