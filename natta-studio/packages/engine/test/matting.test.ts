import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { autoIdCrop } from '@natta/shared';
import { applyOps, composeCutout, ensureMattingModel, modnetInputSize, removeBackgroundAi, setModelDir } from '../src';

const here = path.dirname(fileURLToPath(import.meta.url));
// ใช้โฟลเดอร์ models/ ของโปรเจกต์ (อยู่ใน .gitignore) — ดาวน์โหลดครั้งแรกแล้วใช้ซ้ำ
setModelDir(path.resolve(here, '../../../models'));

describe('matting helpers', () => {
  it('input size: short side 512, multiples of 32', () => {
    expect(modnetInputSize(1024, 1536)).toEqual({ width: 512, height: 768 });
    const s = modnetInputSize(4000, 3000);
    expect(s.height).toBe(512);
    expect(s.width % 32).toBe(0);
  });
  it('composeCutout keeps opaque pixels and removes old background color from soft edges', async () => {
    const w = 64, h = 64;
    const rgb = Buffer.alloc(w * h * 3);
    const alpha = Buffer.alloc(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const a = x < 24 ? 0 : x < 32 ? 0.5 : 1; // ฉาก | ขอบโปร่งแสง | ตัวคน
        const i = y * w + x;
        alpha[i] = Math.round(a * 255);
        // ฉากเดิมสีฟ้า (0,0,255) ตัวคนสีดำ (0,0,0) → ขอบผสม = (0,0,128)
        rgb[i * 3 + 2] = Math.round((1 - a) * 255);
      }
    const out = await composeCutout(rgb, alpha, w, h);
    const px = (x: number, y: number, c: number) => out[(y * w + x) * 4 + c]!;
    expect(px(50, 32, 2)).toBe(0); // ทึบ: ไม่เปลี่ยน
    expect(px(50, 32, 3)).toBe(255);
    expect(px(28, 32, 2)).toBeLessThan(40); // ขอบ: สีฟ้าของฉากเดิมถูกลบออก (เดิม 128)
    expect(px(28, 32, 3)).toBe(128);
    expect(px(5, 32, 3)).toBe(0);
  });
});

describe('removeBackgroundAi (MODNet จริง)', () => {
  beforeAll(async () => {
    await ensureMattingModel();
  }, 180_000);

  it('cuts the person from a real-looking portrait, same size, face kept opaque', async () => {
    const input = fs.readFileSync(path.join(here, 'fixtures/portrait-fictional.jpg'));
    const out = await removeBackgroundAi(input);
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    expect(info.channels).toBe(4);
    expect([info.width, info.height]).toEqual([384, 576]);
    const a = (x: number, y: number) => data[(y * info.width + x) * 4 + 3]!;
    // มุมบน (ผนัง) โปร่งใส
    for (const [x, y] of [[5, 5], [378, 5], [5, 150], [378, 150]] as const) expect(a(x, y)).toBeLessThan(20);
    // ใบหน้าและเสื้อ (สีขาวบนผนังเทา) ยังทึบ
    expect(a(192, 200)).toBeGreaterThan(235);
    expect(a(192, 520)).toBeGreaterThan(235);
    // พิกเซลใบหน้าไม่ถูกเปลี่ยน (ไม่สร้างใหม่)
    const src = await sharp(input).raw().toBuffer();
    const i = (200 * 384 + 192) * 3;
    expect(Math.abs(data[(200 * 384 + 192) * 4]! - src[i]!)).toBeLessThanOrEqual(1);

    // จัดกรอบรูปติดบัตรอัตโนมัติจาก alpha
    const mask = new Uint8Array(info.width * info.height);
    for (let p = 0; p < mask.length; p++) mask[p] = data[p * 4 + 3]!;
    const crop = autoIdCrop(mask, info.width, info.height, info.width, info.height, 25 / 30)!;
    expect(crop).not.toBeNull();
    expect(Math.abs(crop.x + crop.width / 2 - 192)).toBeLessThan(25);
  }, 60_000);

  it('is available as an image op', async () => {
    const input = fs.readFileSync(path.join(here, 'fixtures/portrait-fictional.jpg'));
    const r = await applyOps(input, [{ op: 'removeBackgroundAi' }]);
    expect([r.width, r.height]).toEqual([384, 576]);
  }, 60_000);
});
