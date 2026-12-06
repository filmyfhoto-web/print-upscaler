import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { kmeans, mergePalette, quantizeDespeckle, reducePalette, setModelDir, vectorizeImage } from '../src';

const here = path.dirname(fileURLToPath(import.meta.url));
setModelDir(path.resolve(here, '../../../models'));

// โลโก้ทดสอบ 3 สี: พื้นน้ำเงิน วงกลมเหลือง สี่เหลี่ยมขาว
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240">
<rect width="400" height="240" fill="#0E3C8C"/>
<circle cx="110" cy="120" r="80" fill="#F5B400"/>
<rect x="230" y="60" width="120" height="120" fill="#FFFFFF"/></svg>`;
const logo = (q = 60) => sharp(Buffer.from(LOGO)).jpeg({ quality: q }).toBuffer();
const near = (hexs: string[], rgb: [number, number, number], tol = 14) =>
  hexs.some((h) => {
    const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    return Math.abs(v[0]! - rgb[0]) <= tol && Math.abs(v[1]! - rgb[1]) <= tol && Math.abs(v[2]! - rgb[2]) <= tol;
  });

describe('vectorize: palette helpers', () => {
  it('k-means finds the distinct colours deterministically', () => {
    const px: Array<[number, number, number]> = [];
    for (let i = 0; i < 300; i++) px.push(i % 3 === 0 ? [250, 0, 0] : i % 3 === 1 ? [0, 0, 250] : [10, 200, 10]);
    const a = kmeans(px, 3);
    expect(a).toEqual(kmeans(px, 3));
    for (const c of [[250, 0, 0], [0, 0, 250], [10, 200, 10]] as const) expect(a.some((q) => q[0] === c[0] && q[1] === c[1] && q[2] === c[2])).toBe(true);
  });

  it('merges near-identical colours, weighted by count', () => {
    const m = mergePalette(
      [
        { c: [100, 100, 100], n: 30 },
        { c: [110, 100, 100], n: 10 },
        { c: [250, 250, 250], n: 5 },
      ],
      20,
    );
    expect(m).toHaveLength(2);
    expect(m[0]!.n).toBe(40);
    expect(m[0]!.c[0]).toBeCloseTo(102.5);
  });

  it('reduces to the requested count by merging the closest colours', () => {
    const r = reducePalette(
      [
        { c: [14, 60, 140], n: 100 },
        { c: [245, 180, 0], n: 50 },
        { c: [255, 255, 255], n: 10 },
      ],
      2,
    );
    expect(r).toHaveLength(2);
    expect(r[0]!.c).toEqual([14, 60, 140]); // น้ำเงินไม่ถูกรวม (ไกลสุด)
    expect(r[1]!.n).toBe(60);
  });

  it('edge pixels mixing two colours never become a third colour', () => {
    // พิกเซลกลางระหว่างขาวกับน้ำเงินที่อมเหลืองเล็กน้อย (สีเพี้ยนจาก JPEG) — ต้องเป็นขาวหรือน้ำเงิน ไม่ใช่เหลือง
    const d = new Uint8Array([150, 160, 150, 255]);
    const out = quantizeDespeckle(d, 1, 1, [
      [14, 60, 140],
      [245, 180, 0],
      [255, 255, 255],
    ]);
    expect([...out.slice(0, 3)]).not.toEqual([245, 180, 0]);
  });

  it('despeckle removes isolated pixels and keeps only palette colours', () => {
    const w = 9;
    const h = 9;
    const d = new Uint8Array(w * h * 4);
    for (let p = 0; p < w * h; p++) d.set([20, 20, 200, 255], p * 4);
    d.set([240, 200, 0, 255], (4 * w + 4) * 4); // จุดเหลืองจุดเดียว
    const out = quantizeDespeckle(d, w, h, [
      [20, 20, 200],
      [240, 200, 0],
    ]);
    for (let p = 0; p < w * h; p++) expect([...out.slice(p * 4, p * 4 + 4)]).toEqual([20, 20, 200, 255]);
  });
});

describe('vectorize: image → SVG', () => {
  it('traces a JPEG logo into a real SVG with the true colours (auto palette)', async () => {
    const r = await vectorizeImage(await logo(), { aiPrep: false });
    expect(r.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(r.svg).toContain('viewBox="0 0 400 240"');
    expect(r.width).toBe(400);
    expect(r.palette.length).toBe(3);
    expect(near(r.palette, [14, 60, 140])).toBe(true);
    expect(near(r.palette, [245, 180, 0])).toBe(true);
    expect(near(r.palette, [255, 255, 255])).toBe(true);
    expect(r.paths).toBeGreaterThanOrEqual(3);
    expect(r.paths).toBeLessThan(40);
    // SVG แสดงผลกลับเป็นภาพได้ และสีตรงตำแหน่ง
    const { data, info } = await sharp(Buffer.from(r.svg)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => [...data.slice((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
    expect(at(110, 120)[2]).toBeLessThan(40); // เหลือง
    expect(Math.min(...at(290, 120))).toBeGreaterThan(235); // ขาว
    expect(at(20, 20)[2]).toBeGreaterThan(120); // น้ำเงิน
  });

  it('removes the background colour and honours a fixed colour count', async () => {
    const r = await vectorizeImage(await logo(), { aiPrep: false, removeBackground: true, colors: 2 });
    expect(r.palette.length).toBe(2);
    const { data, info } = await sharp(Buffer.from(r.svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(data[(20 * info.width + 20) * 4 + 3]).toBe(0); // พื้นโปร่งใส
    expect(data[(120 * info.width + 110) * 4 + 3]).toBe(255); // วงกลม
    expect(data[(120 * info.width + 290) * 4 + 3]).toBe(255); // สี่เหลี่ยม (รวมกับสีที่ใกล้สุด)
  });

  it('cleans a small JPEG with the local AI first (no halo colours)', async () => {
    const small = await sharp(await logo(50)).resize(200, 120).jpeg({ quality: 50 }).toBuffer();
    const r = await vectorizeImage(small, { detail: 'low' });
    expect(r.width).toBe(200);
    expect(r.palette.length).toBe(3);
  }, 60_000);
});
