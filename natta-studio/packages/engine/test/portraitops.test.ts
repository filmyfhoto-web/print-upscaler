import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { blendKeep, isNearlyGrayscale, mergeLumaChroma, rowKeepMask, smoothSkin, isSkinTone, readRgb } from '../src';

const luma = (b: Buffer, i: number) => 0.299 * b[i * 3]! + 0.587 * b[i * 3 + 1]! + 0.114 * b[i * 3 + 2]!;

describe('ประกอบผล AI กับภาพต้นฉบับ', () => {
  it('ลงสี: ความสว่างทุกพิกเซลมาจากภาพเดิม (รายละเอียดใบหน้าไม่ถูกแก้)', () => {
    const n = 64;
    const orig = Buffer.alloc(n * 3);
    const ai = Buffer.alloc(n * 3);
    for (let i = 0; i < n; i++) {
      const g = 90 + Math.round(i * 1.6); // ช่วงที่ไม่ถูกตัดค่าเกิน 0–255
      orig.set([g, g, g], i * 3);
      ai.set([180, 120 + (i % 7) * 10, 90], i * 3); // AI เปลี่ยนรายละเอียดมั่ว ๆ
    }
    const out = mergeLumaChroma(orig, ai, n);
    for (let i = 0; i < n; i++) expect(Math.abs(luma(out, i) - luma(orig, i))).toBeLessThanOrEqual(2);
    expect(isNearlyGrayscale(orig, n)).toBe(true);
    expect(isNearlyGrayscale(out, n)).toBe(false);
  });

  it('ลงสี: สีจาก AI จัดมาก (เขียวล้วน) ก็ยังคงความสว่างเดิม — ลดความอิ่มสีแทนการตัดค่า', () => {
    const n = 5;
    const orig = Buffer.from([20, 20, 20, 80, 80, 80, 128, 128, 128, 200, 200, 200, 250, 250, 250]);
    const ai = Buffer.alloc(n * 3);
    for (let i = 0; i < n; i++) ai.set([0, 255, 0], i * 3);
    const out = mergeLumaChroma(orig, ai, n);
    for (let i = 0; i < n; i++) {
      expect(Math.abs(luma(out, i) - luma(orig, i))).toBeLessThanOrEqual(1);
      expect(out[i * 3 + 1]!).toBeGreaterThanOrEqual(out[i * 3]!);
    }
  });

  it('คงพิกเซลเดิม 100% ในแถวที่ป้องกัน', () => {
    const W = 4;
    const H = 4;
    const orig = Buffer.alloc(W * H * 3, 10);
    const ai = Buffer.alloc(W * H * 3, 250);
    const keep = rowKeepMask(W, H, (y) => (y < 2 ? 255 : y === 2 ? 128 : 0));
    const out = blendKeep(orig, ai, keep, W * H);
    expect(out[0]).toBe(10);
    expect(out[(1 * W + 3) * 3]).toBe(10);
    expect(out[(3 * W) * 3]).toBe(250);
    expect(out[(2 * W) * 3]).toBeGreaterThan(10);
    expect(out[(2 * W) * 3]).toBeLessThan(250);
  });

  it('ปรับผิวเนียน: ไม่แตะพิกเซลที่ไม่ใช่โทนผิว', async () => {
    expect(isSkinTone(224, 172, 140)).toBe(true);
    expect(isSkinTone(30, 60, 200)).toBe(false);
    // ครึ่งซ้ายโทนผิวมีจุดด่าง ครึ่งขวาสีน้ำเงินมีลาย
    const W = 80;
    const H = 40;
    const raw = Buffer.alloc(W * H * 3);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 3;
        if (x < 40) raw.set((x + y) % 5 === 0 ? [190, 140, 115] : [226, 175, 145], i);
        else raw.set((x + y) % 2 ? [20, 40, 200] : [60, 90, 230], i);
      }
    const png = await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
    const out = await readRgb(await smoothSkin(png, 1));
    const src = await readRgb(png);
    // ฝั่งน้ำเงิน (ห่างขอบผิว) เหมือนเดิมทุกพิกเซล
    for (let y = 0; y < H; y++)
      for (let x = 60; x < W; x++) {
        const i = (y * W + x) * 3;
        expect(out.data[i + 2]).toBe(src.data[i + 2]);
      }
    // ฝั่งผิว จุดด่างจางลง
    const spot = (12 * W + 8) * 3; // (8+12)%5 === 0
    expect(out.data[spot]!).toBeGreaterThan(src.data[spot]!);
  });
});
