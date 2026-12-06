import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { applyOps, removeDust, whiteBalance } from '../src';

/** ภาพไล่เฉด + วงกลมสีเข้ม (ขอบวัตถุจริง) + ฝุ่นขาว/คราบดำ + รอยขีดบาง */
async function damaged() {
  const W = 240;
  const H = 180;
  const clean = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      const inDisc = (x - 80) ** 2 + (y - 90) ** 2 < 40 ** 2;
      const v = inDisc ? 60 : 120 + Math.round((x / W) * 60);
      clean[i] = v + 10;
      clean[i + 1] = v;
      clean[i + 2] = v - 10;
    }
  const dirty = Buffer.from(clean);
  const set = (x: number, y: number, v: number) => {
    const i = (y * W + x) * 3;
    dirty[i] = dirty[i + 1] = dirty[i + 2] = v;
  };
  const specks: Array<[number, number, number]> = [
    [160, 40, 255],
    [200, 140, 255],
    [30, 160, 0],
    [180, 100, 10],
    [85, 95, 250], // ฝุ่นบนวงกลม
  ];
  for (const [x, y, v] of specks) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) set(x + dx, y + dy, v);
  // รอยขีดขาวเฉียงยาว 80 px หนา 1 px
  for (let t = 0; t < 80; t++) set(140 + t, 20 + Math.round(t * 0.5), 250);
  const png = (b: Buffer) => sharp(b, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  return { W, H, clean, dirty: await png(dirty), specks };
}

async function rgb(buf: Buffer) {
  return (await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true })).data;
}

describe('restore', () => {
  it('removes dust specks and a thin scratch but keeps real object edges', async () => {
    const d = await damaged();
    const r = await removeDust(d.dirty, { strength: 2, scratches: true });
    expect(r.defects).toBeGreaterThanOrEqual(6);
    const out = await rgb(r.data);
    const err = (x: number, y: number) => Math.abs(out[(y * d.W + x) * 3 + 1]! - d.clean[(y * d.W + x) * 3 + 1]!);
    for (const [x, y] of d.specks) expect(err(x, y)).toBeLessThan(12);
    for (let t = 0; t < 80; t += 7) expect(err(140 + t, 20 + Math.round(t * 0.5))).toBeLessThan(14);
    // ขอบวงกลม (วัตถุจริง) ไม่ถูกแก้
    let edgeChanged = 0;
    for (let a = 0; a < 360; a += 3) {
      const x = Math.round(80 + 40 * Math.cos((a * Math.PI) / 180));
      const y = Math.round(90 + 40 * Math.sin((a * Math.PI) / 180));
      if (err(x, y) > 0) edgeChanged++;
    }
    expect(edgeChanged).toBe(0);
    // แก้แค่ส่วนน้อยของภาพ
    expect(r.fixedPixels).toBeLessThan(d.W * d.H * 0.03);
  });

  it('leaves the scratch alone when scratches are off', async () => {
    const d = await damaged();
    const r = await removeDust(d.dirty, { strength: 2, scratches: false });
    const out = await rgb(r.data);
    expect(out[(40 * d.W + 180) * 3 + 1]).toBeGreaterThan(200);
  });

  it('neutralises a yellow cast and keeps alpha', async () => {
    const W = 64;
    const raw = Buffer.alloc(W * W * 4);
    for (let i = 0; i < W * W; i++) {
      const v = 80 + ((i % W) * 100) / W;
      raw[i * 4] = Math.min(255, v * 1.2);
      raw[i * 4 + 1] = Math.min(255, v * 1.1);
      raw[i * 4 + 2] = v * 0.75;
      raw[i * 4 + 3] = i < W ? 0 : 255;
    }
    const input = await sharp(raw, { raw: { width: W, height: W, channels: 4 } }).png().toBuffer();
    const out = await sharp(await whiteBalance(input, 1)).raw().toBuffer({ resolveWithObject: true });
    expect(out.info.channels).toBe(4);
    let r = 0;
    let b = 0;
    for (let i = W; i < W * W; i++) {
      r += out.data[i * 4]!;
      b += out.data[i * 4 + 2]!;
    }
    expect(Math.abs(r - b) / (W * W)).toBeLessThan(6);
    expect(out.data[3]).toBe(0);
  });

  it('runs through applyOps', async () => {
    const d = await damaged();
    const r = await applyOps(d.dirty, [{ op: 'removeDust', strength: 1 }, { op: 'whiteBalance', strength: 0.5 }]);
    expect(r.width).toBe(d.W);
    expect(r.height).toBe(d.H);
  });
});
