import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import zlib from 'node:zlib';
import {
  stitchTiles, encodeRaster, buildRasterPdf, applyOps, removeBackgroundByEdgeFlood,
  detectFileType, assertSafeSvg, parseFont, weightFromSubfamily, probeImage, validateIcc,
} from '../src';
import { planTiles } from '@natta/shared';

const FONT_DIR = path.resolve(__dirname, '../../../apps/desktop/public/fonts');

async function solid(w: number, h: number, color: string, alpha = 1) {
  return sharp({ create: { width: w, height: h, channels: 4, background: { ...hex(color), alpha } } }).png().toBuffer();
}
function hex(c: string) {
  return { r: parseInt(c.slice(1, 3), 16), g: parseInt(c.slice(3, 5), 16), b: parseInt(c.slice(5, 7), 16) };
}

describe('tiled stitching', () => {
  it('stitches tiles in the right positions', async () => {
    const plan = planTiles(300, 200, 128);
    const colors = ['#ff0000', '#00ff00', '#0000ff'];
    const tiles = await Promise.all(plan.tiles.map(async (t) => ({ x: t.x, y: t.y, data: await solid(t.width, t.height, colors[t.col % 3]!) })));
    const out = await stitchTiles({ width: 300, height: 200, tiles, transparent: false });
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    expect(info.width).toBe(300);
    const px = (x: number, y: number) => [...data.subarray((y * 300 + x) * info.channels, (y * 300 + x) * info.channels + 3)];
    expect(px(10, 10)).toEqual([255, 0, 0]);
    expect(px(140, 150)).toEqual([0, 255, 0]);
    expect(px(299, 199)).toEqual([0, 0, 255]);
  });

  it('handles an image larger than browser canvas area limit (300 MP) without error', async () => {
    // 20000 x 15000 = 300 ล้านพิกเซล (เกินขีดจำกัด canvas ~268MP)
    const W = 20000, H = 15000;
    const tile = await solid(4096, 4096, '#3f82c4');
    const plan = planTiles(W, H, 4096);
    const out = await stitchTiles({ width: W, height: H, tiles: plan.tiles.map((t) => ({ x: t.x, y: t.y, data: tile })), transparent: false });
    const enc = await encodeRaster(out, { format: 'jpg', dpi: 72, colorMode: 'rgb', jpegQuality: 80 });
    expect(enc.width).toBe(W);
    expect(enc.height).toBe(H);
  }, 120_000);
});

describe('encoding', () => {
  it('embeds DPI and converts to real CMYK via ICC', async () => {
    const src = await solid(200, 100, '#3F82C4');
    const jpg = await encodeRaster(src, { format: 'jpg', dpi: 150, colorMode: 'cmyk' });
    const m = await sharp(jpg.data).metadata();
    expect(m.space).toBe('cmyk');
    expect(m.channels).toBe(4);
    expect(m.density).toBe(150);
    expect(m.icc?.length).toBeGreaterThan(1000);
    const tif = await encodeRaster(src, { format: 'tiff', dpi: 300, colorMode: 'cmyk' });
    expect((await sharp(tif.data).metadata()).space).toBe('cmyk');
    const png = await encodeRaster(await solid(10, 10, '#000000', 0), { format: 'png', dpi: 300, colorMode: 'rgb', transparent: true });
    const pm = await sharp(png.data).metadata();
    expect(pm.hasAlpha).toBe(true);
    expect(pm.density).toBe(300);
    await expect(encodeRaster(src, { format: 'png', dpi: 300, colorMode: 'cmyk' })).rejects.toThrow('CMYK');
  });

  it('rejects non-CMYK ICC profile', async () => {
    const jpg = await sharp(await solid(10, 10, '#ffffff')).withIccProfile('srgb').jpeg().toBuffer();
    const icc = (await sharp(jpg).metadata()).icc!;
    expect(() => validateIcc(icc)).toThrow('ไม่ใช่ CMYK');
  });
});

describe('pdf', () => {
  it('creates a print PDF with trim and bleed boxes at true size', async () => {
    const img = await sharp(await solid(100, 60, '#102A43')).jpeg().toBuffer();
    const pdfBuf = await buildRasterPdf({ image: img, trimWidthMm: 2400, trimHeightMm: 1200, bleedMm: 5, cropMarks: true, title: 'test', slug: 'JOB-1 240x120cm' });
    const pdf = await PDFDocument.load(pdfBuf);
    const page = pdf.getPage(0);
    const trim = page.getTrimBox();
    expect(trim.width / 72 * 25.4).toBeCloseTo(2400, 1);
    expect(trim.height / 72 * 25.4).toBeCloseTo(1200, 1);
    const bleed = page.getBleedBox();
    expect(bleed.width / 72 * 25.4).toBeCloseTo(2410, 1);
  });

  it('writes die-cut lines as a CutContour spot colour vector path (not in the image)', async () => {
    const img = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#ffffff' } }).jpeg().toBuffer();
    const cut = [
      [
        { op: 'M' as const, p: [5, 5] },
        { op: 'L' as const, p: [45, 5] },
        { op: 'C' as const, p: [50, 5, 50, 45, 45, 45] },
        { op: 'L' as const, p: [5, 45] },
        { op: 'Z' as const, p: [] },
      ],
    ];
    const buf = await buildRasterPdf({ image: img, trimWidthMm: 50, trimHeightMm: 50, bleedMm: 2, cropMarks: true, title: 'sticker', cutPaths: cut });
    const pdf = await PDFDocument.load(buf);
    const page = pdf.getPage(0);
    const res = page.node.Resources()!;
    const cs = res.lookup(PDFName.of('ColorSpace'), PDFDict).lookup(PDFName.of('CutCS'), PDFArray);
    expect(cs.get(0)!.toString()).toBe('/Separation');
    expect(cs.get(1)!.toString()).toBe('/CutContour');
    const gs = res.lookup(PDFName.of('ExtGState'), PDFDict).lookup(PDFName.of('CutGS'), PDFDict);
    expect(gs.get(PDFName.of('OP'))!.toString()).toBe('true');
    // อ่านคำสั่งวาดของหน้า (คลายการบีบอัด)
    const contents = page.node.Contents()!;
    const streams = contents instanceof PDFArray ? contents.asArray().map((r) => pdf.context.lookup(r)) : [contents];
    const text = streams
      .map((st) => {
        const raw = st as PDFRawStream;
        const bytes = raw.contents;
        const filter = raw.dict.get(PDFName.of('Filter'))?.toString();
        return filter === '/FlateDecode' ? zlib.inflateSync(Buffer.from(bytes)).toString('latin1') : Buffer.from(bytes).toString('latin1');
      })
      .join('\n');
    expect(text).toMatch(/\/CutCS CS\s+1 SCN/);
    expect(text).toMatch(/ c\n/); // เส้นโค้ง
    expect(text).toMatch(/h\s+S/); // ปิดเส้นแล้วลากเส้น (ไม่ระบายสี)
    // มุมซ้ายบนของ trim (5,5 มม.) → พิกัด PDF
    const t = page.getTrimBox();
    const x = (t.x + 5 * 72 / 25.4).toFixed(3).replace(/\.?0+$/, '');
    expect(text).toContain(`${x} `);
  });
});

describe('image ops (non-generative)', () => {
  it('upscales 2x with lanczos and keeps aspect', async () => {
    const r = await applyOps(await solid(120, 80, '#888888'), [{ op: 'upscale', factor: 2 }, { op: 'sharpen' }, { op: 'denoise', strength: 1 }, { op: 'adjust', brightness: 1.1, contrast: 1.2, saturation: 1.1 }, { op: 'autoLevels' }]);
    expect(r.width).toBe(240);
    expect(r.height).toBe(160);
  });

  it('extends canvas in all modes', async () => {
    for (const mode of ['mirror', 'edge', 'blur', 'color'] as const) {
      const r = await applyOps(await solid(100, 100, '#ff0000'), [{ op: 'extendCanvas', top: 10, right: 20, bottom: 10, left: 20, mode }]);
      expect([r.width, r.height]).toEqual([140, 120]);
    }
  });

  it('removes a flat background but keeps subject pixels untouched', async () => {
    // พื้นขาว + สี่เหลี่ยมแดงตรงกลาง
    const bg = await solid(100, 100, '#ffffff');
    const subject = await solid(40, 40, '#cc2222');
    const img = await sharp(bg).composite([{ input: subject, left: 30, top: 30 }]).png().toBuffer();
    const out = await removeBackgroundByEdgeFlood(img, 30, 0);
    const { data } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => [...data.subarray((y * 100 + x) * 4, (y * 100 + x) * 4 + 4)];
    expect(at(5, 5)[3]).toBe(0);
    expect(at(50, 50)).toEqual([0xcc, 0x22, 0x22, 255]);
  });

  it('keeps the subject opaque when feathering (regression: blurred mask channel count)', async () => {
    const subject = await sharp({ create: { width: 40, height: 30, channels: 3, background: { r: 216, g: 160, b: 101 } } }).png().toBuffer();
    const img = await sharp({ create: { width: 120, height: 90, channels: 3, background: { r: 255, g: 255, b: 255 } } })
      .composite([{ input: subject, left: 40, top: 10 }])
      .png()
      .toBuffer();
    const out = await removeBackgroundByEdgeFlood(img, 30, 1.2);
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    const a = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
    expect(a(2, 2)).toBe(0);
    expect(a(117, 87)).toBe(0);
    expect(a(60, 25)).toBe(255);
    expect(a(50, 35)).toBe(255);
  });
});

describe('alpha handling on encode', () => {
  it('flattens opaque exports onto white and keeps alpha only for transparent PNG', async () => {
    const half = await sharp({ create: { width: 10, height: 10, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } } }).png().toBuffer();
    const opaque = await encodeRaster(half, { format: 'png', dpi: 150, colorMode: 'rgb' });
    const mo = await sharp(opaque.data).metadata();
    expect(mo.hasAlpha).toBe(false);
    expect(mo.density).toBe(150);
    const { data } = await sharp(opaque.data).raw().toBuffer({ resolveWithObject: true });
    expect(Math.abs(data[1]! - 128)).toBeLessThanOrEqual(2); // แดงครึ่งโปร่งใสบนพื้นขาว
    const keep = await encodeRaster(half, { format: 'png', dpi: 150, colorMode: 'rgb', transparent: true });
    expect((await sharp(keep.data).metadata()).hasAlpha).toBe(true);
    const tif = await encodeRaster(half, { format: 'tiff', dpi: 300, colorMode: 'rgb' });
    expect((await sharp(tif.data).metadata()).hasAlpha).toBe(false);
  });
});

describe('file validation', () => {
  it('detects types by content', async () => {
    expect(detectFileType(await solid(2, 2, '#000000'))?.mime).toBe('image/png');
    expect(detectFileType(await sharp(await solid(2, 2, '#000000')).jpeg().toBuffer())?.mime).toBe('image/jpeg');
    expect(detectFileType(Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>'))?.mime).toBe('image/svg+xml');
    expect(detectFileType(Buffer.from('MZ\x90\x00 this is an exe file'))).toBeNull();
    expect(detectFileType(fs.readFileSync(path.join(FONT_DIR, 'Sarabun-Regular.ttf')))?.kind).toBe('font');
  });

  it('rejects dangerous SVG', () => {
    expect(() => assertSafeSvg(Buffer.from('<svg><script>alert(1)</script></svg>'))).toThrow();
    expect(() => assertSafeSvg(Buffer.from('<svg onload="x()"></svg>'))).toThrow();
    expect(() => assertSafeSvg(Buffer.from('<svg><image href="https://evil/x.png"/></svg>'))).toThrow();
    expect(() => assertSafeSvg(Buffer.from('<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#f00"/></svg>'))).not.toThrow();
  });

  it('parses Thai font names and licensing flags', () => {
    const info = parseFont(fs.readFileSync(path.join(FONT_DIR, 'Kanit-Bold.ttf')));
    expect(info.family).toBe('Kanit');
    expect(weightFromSubfamily(info.subfamily)).toBe(700);
    expect(info.supportsThai).toBe(true);
    expect(info.embedding).toBe('installable');
    expect(() => parseFont(Buffer.from('not a font at all....'))).toThrow();
  });

  it('probes images', async () => {
    const p = await probeImage(await solid(33, 44, '#123456'));
    expect([p.width, p.height, p.format]).toEqual([33, 44, 'png']);
  });
});
