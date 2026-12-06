import { describe, expect, it } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { applyOps, extractZip, setModelDir, srTiles, SR_PAD, SR_TILE, upscaleAi, ensureUpscaleModel } from '../src';

const here = path.dirname(fileURLToPath(import.meta.url));
setModelDir(path.resolve(here, '../../../models'));
const portrait = fs.readFileSync(path.join(here, 'fixtures/portrait-fictional.jpg'));

/** สร้าง zip เล็ก ๆ (ไฟล์หนึ่ง deflate อีกไฟล์ stored) สำหรับทดสอบตัวแตกไฟล์ */
function makeZip(entries: { name: string; data: Buffer; deflate: boolean }[]) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let off = 0;
  for (const e of entries) {
    const body = e.deflate ? zlib.deflateRawSync(e.data) : e.data;
    const name = Buffer.from(e.name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(e.deflate ? 8 : 0, 8);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(e.data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(e.deflate ? 8 : 0, 10);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(e.data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(off, 42);
    locals.push(lh, name, body);
    centrals.push(ch, name);
    off += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

describe('model zip extraction', () => {
  it('extracts wanted files by base name (stored + deflate) and ignores others', () => {
    const a = Buffer.from('hello model '.repeat(200));
    const b = Buffer.from([1, 2, 3, 4, 5]);
    const zip = makeZip([
      { name: 'pkg/sub/model.onnx', data: a, deflate: true },
      { name: 'pkg/sub/model.data', data: b, deflate: false },
      { name: 'pkg/metadata.json', data: Buffer.from('{}'), deflate: true },
    ]);
    const got = extractZip(zip, ['model.onnx', 'model.data']);
    expect([...got.keys()].sort()).toEqual(['model.data', 'model.onnx']);
    expect(got.get('model.onnx')!.equals(a)).toBe(true);
    expect(got.get('model.data')!.equals(b)).toBe(true);
    expect(() => extractZip(Buffer.from('not a zip at all, definitely not'), ['x'])).toThrow();
  });
});

describe('super-resolution tiling', () => {
  for (const [w, h] of [
    [50, 30],
    [128, 128],
    [129, 300],
    [1000, 777],
  ] as const) {
    it(`covers every pixel exactly once with context (${w}×${h})`, () => {
      const seen = new Uint8Array(w * h);
      for (const t of srTiles(w, h)) {
        // ชิ้นอยู่ในภาพ (ยกเว้นภาพเล็กกว่าชิ้น) และส่วนกลางอยู่ในชิ้น
        if (w >= SR_TILE) expect(t.tx + SR_TILE).toBeLessThanOrEqual(w);
        if (h >= SR_TILE) expect(t.ty + SR_TILE).toBeLessThanOrEqual(h);
        expect(t.x0).toBeGreaterThanOrEqual(t.tx);
        expect(t.x1).toBeLessThanOrEqual(t.tx + SR_TILE);
        expect(t.y1).toBeLessThanOrEqual(t.ty + SR_TILE);
        // มีบริบทรอบส่วนกลางอย่างน้อย SR_PAD px ยกเว้นติดขอบภาพ
        if (t.x0 > 0) expect(t.x0 - t.tx).toBeGreaterThanOrEqual(SR_PAD);
        if (t.x1 < w) expect(t.tx + SR_TILE - t.x1).toBeGreaterThanOrEqual(SR_PAD);
        if (t.y0 > 0) expect(t.y0 - t.ty).toBeGreaterThanOrEqual(SR_PAD);
        for (let y = t.y0; y < t.y1; y++) for (let x = t.x0; x < t.x1; x++) seen[y * w + x]!++;
      }
      expect(seen.every((v) => v === 1)).toBe(true);
    });
  }
});

describe('AI upscale (Real-ESRGAN, real model)', () => {
  it('downloads/verifies the model and upscales to the exact size, close to the original look', async () => {
    await ensureUpscaleModel();
    const small = await sharp(portrait).resize(96, 144).png().toBuffer();
    const out = await upscaleAi(small, { scale: 2.5, strength: 1 });
    const m = await sharp(out).metadata();
    expect([m.width, m.height]).toEqual([240, 360]);
    // เทียบกับ Lanczos: AI ไม่เปลี่ยนสี/โครงภาพ (ค่าเฉลี่ยต่างกันน้อย) แต่คมกว่า
    const lan = await sharp(small).resize(240, 360, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
    const ai = await sharp(out).removeAlpha().raw().toBuffer();
    let diff = 0;
    for (let i = 0; i < ai.length; i++) diff += Math.abs(ai[i]! - lan[i]!);
    expect(diff / ai.length).toBeLessThan(12);
    const sharpness = async (b: Buffer) =>
      (
        await sharp(b, { raw: { width: 240, height: 360, channels: 3 } })
          .greyscale()
          .convolve({ width: 3, height: 3, kernel: [0, -1, 0, -1, 4, -1, 0, -1, 0] })
          .stats()
      ).channels[0]!.stdev;
    expect(await sharpness(ai)).toBeGreaterThan(await sharpness(lan));
  }, 120_000);

  it('strength 0 equals plain Lanczos, and transparency is kept', async () => {
    const raw = Buffer.alloc(40 * 30 * 4);
    for (let i = 0; i < 40 * 30; i++) {
      raw[i * 4] = 200;
      raw[i * 4 + 1] = 40;
      raw[i * 4 + 2] = 90;
      raw[i * 4 + 3] = i % 40 < 20 ? 255 : 0;
    }
    const png = await sharp(raw, { raw: { width: 40, height: 30, channels: 4 } })
      .png()
      .toBuffer();
    const out = await upscaleAi(png, { scale: 2, strength: 0 });
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height, info.channels]).toEqual([80, 60, 4]);
    expect(data[(30 * 80 + 5) * 4 + 3]).toBe(255);
    expect([...data.subarray((30 * 80 + 5) * 4, (30 * 80 + 5) * 4 + 3)]).toEqual([200, 40, 90]); // สีเดิม (Lanczos ของสีเรียบ)
    expect(data[(30 * 80 + 75) * 4 + 3]).toBe(0);
    const ai = await upscaleAi(png, { scale: 2, strength: 1 });
    expect((await sharp(ai).metadata()).channels).toBe(4);
  }, 120_000);

  it('is available as an image op and refuses images over the size limit', async () => {
    const small = await sharp(portrait).resize(64, 96).png().toBuffer();
    const r = await applyOps(small, [{ op: 'upscaleAi', scale: 4, strength: 0.6 }]);
    expect([r.width, r.height]).toEqual([256, 384]);
    process.env.NATTA_AI_UPSCALE_MAX_MP = '0.001';
    try {
      await expect(upscaleAi(small, { scale: 2 })).rejects.toThrow(/ใหญ่เกินไป/);
    } finally {
      delete process.env.NATTA_AI_UPSCALE_MAX_MP;
    }
  }, 120_000);
});
