import { describe, expect, it } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { applyOps, extractZip, setModelDir, srTiles, SR_PAD, SR_TILE, upscaleAi, ensureUpscaleModel } from '../src';

/** ความคมของขอบ = ส่วนเบี่ยงเบนของ Laplacian (stats() ของ sharp ไม่นับขั้นตอนก่อนหน้า จึงเรนเดอร์เป็นบัฟเฟอร์ก่อน) */
const lap = async (b: Buffer, w: number, h: number) => {
  const edges = await sharp(b, { raw: { width: w, height: h, channels: 3 } }).greyscale().convolve({ width: 3, height: 3, kernel: [0, -1, 0, -1, 4, -1, 0, -1, 0], offset: 128 }).png().toBuffer();
  return (await sharp(edges).stats()).channels[0]!.stdev;
};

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
    expect(await lap(ai, 240, 360)).toBeGreaterThan(await lap(lan, 240, 360));
  }, 120_000);

  it('sign mode (colour + graphic) keeps navy text navy instead of drifting to black, and keeps edges sharp', async () => {
    await ensureUpscaleModel();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="#fff"/><rect x="0" y="0" width="800" height="110" fill="#d7141a"/><text x="30" y="85" font-family="sans-serif" font-size="70" font-weight="700" fill="#ffd200">SALE 50%</text><text x="30" y="250" font-family="sans-serif" font-size="90" font-weight="700" fill="#102a43">081-234-5678</text></svg>`;
    const gt = await sharp(Buffer.from(svg)).png().toBuffer();
    const lo = await sharp(gt).resize(200, 100, { kernel: 'cubic' }).jpeg({ quality: 70 }).toBuffer();
    const navyDE = async (png: Buffer) => {
      const g = await sharp(gt).removeAlpha().raw().toBuffer();
      const o = await sharp(png).removeAlpha().raw().toBuffer();
      let d = 0;
      let n = 0;
      for (let i = 0; i < g.length; i += 3) {
        if (Math.abs(g[i]! - 16) + Math.abs(g[i + 1]! - 42) + Math.abs(g[i + 2]! - 67) > 6) continue;
        d += Math.hypot(o[i]! - 16, o[i + 1]! - 42, o[i + 2]! - 67);
        n++;
      }
      return d / n;
    };
    const plain = await upscaleAi(lo, { scale: 4, strength: 1 });
    const sign = await upscaleAi(lo, { scale: 4, strength: 1, tune: { colour: true, graphic: true } });
    expect((await sharp(sign).metadata()).width).toBe(800);
    expect(await navyDE(sign)).toBeLessThan(await navyDE(plain));
    const lan = await sharp(lo).resize(800, 400, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
    expect(await lap(await sharp(sign).removeAlpha().raw().toBuffer(), 800, 400)).toBeGreaterThan(await lap(lan, 800, 400));
    // ทุกตัวเลือกพร้อมกัน (ล้างรอยแตก/เม็ดสกรีน/เพิ่มความคม/สีพิมพ์) ทำงานได้และขนาดถูกต้อง · strength 0 + graphic ก็ใช้ได้
    const all = await upscaleAi(lo, { scale: 2, strength: 0.7, tune: { colour: true, graphic: true, jpeg: true, descreen: true, deblur: true, print: true } });
    expect((await sharp(all).metadata()).width).toBe(400);
    const noAi = await upscaleAi(lo, { scale: 2, strength: 0, tune: { graphic: true } });
    expect((await sharp(noAi).metadata()).height).toBe(200);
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

  it('goes beyond ×4 for large signs (AI ×4 then Lanczos) and can sharpen without resizing (×1)', async () => {
    // กราฟิกป้าย: พื้นสีเรียบ + วงกลม + ตัวอักษร บีบอัด JPEG คุณภาพต่ำ
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="100"><rect width="240" height="100" fill="#0E3C8C"/><circle cx="40" cy="50" r="28" fill="#F5B400"/><rect x="90" y="30" width="120" height="14" fill="#fff"/><rect x="90" y="56" width="80" height="10" fill="#F5B400"/></svg>`;
    const lo = await sharp(Buffer.from(svg)).resize(120, 50).jpeg({ quality: 40 }).toBuffer();
    const x8 = await upscaleAi(lo, { scale: 8 });
    expect([(await sharp(x8).metadata()).width, (await sharp(x8).metadata()).height]).toEqual([960, 400]);
    const x8raw = await sharp(x8).removeAlpha().raw().toBuffer();
    const lan = await sharp(lo).resize(960, 400, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
    // พื้นสีเรียบของ AI สะอาดกว่า (สีน้ำเงินตรงกลางพื้นที่ว่างแปรปรวนน้อยกว่า Lanczos ที่ติดรอยแตก JPEG)
    const patchVar = async (b: Buffer) => {
      // stats() ของ sharp คำนวณจากภาพทั้งภาพ จึงต้องครอปเป็นบัฟเฟอร์ก่อน
      const patch = await sharp(b, { raw: { width: 960, height: 400, channels: 3 } }).extract({ left: 600, top: 300, width: 300, height: 80 }).png().toBuffer();
      return (await sharp(patch).stats()).channels.reduce((a, c) => a + c.stdev, 0);
    };
    expect(await patchVar(x8raw)).toBeLessThan(await patchVar(lan));
    // ×1 = ปรับชัด: ขนาดเดิม แต่ขอบคมกว่าเดิม
    const same = await upscaleAi(lo, { scale: 1 });
    const m = await sharp(same).metadata();
    expect([m.width, m.height]).toEqual([120, 50]);
    expect(await lap(await sharp(same).removeAlpha().raw().toBuffer(), 120, 50)).toBeGreaterThan(await lap(await sharp(lo).removeAlpha().raw().toBuffer(), 120, 50));
  }, 120_000);

  it('refuses outputs over the pixel cap with a hint to lower the DPI', async () => {
    const small = await sharp(portrait).resize(64, 96).png().toBuffer();
    process.env.NATTA_AI_UPSCALE_MAX_OUTPUT_MP = '0.05';
    try {
      await expect(upscaleAi(small, { scale: 4 })).rejects.toThrow(/ลด DPI/);
    } finally {
      delete process.env.NATTA_AI_UPSCALE_MAX_OUTPUT_MP;
    }
  });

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
