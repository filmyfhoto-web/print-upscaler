import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { analyzeColors, analyzeTextRegion, applyOps, detectTextRegions, eraseRegions, pushPullFill, setModelDir, tidyThaiOcr } from '../src';

const here = path.dirname(fileURLToPath(import.meta.url));
setModelDir(path.resolve(here, '../../../models'));

// ป้ายทดสอบ: พื้นน้ำเงิน ตัวหนังสือขาว/เหลือง (ฟอนต์ไทยในเครื่อง ถ้าไม่มีจะใช้ฟอนต์ระบบ)
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="200">
<rect width="480" height="200" fill="#0E3C8C"/>
<circle cx="70" cy="100" r="52" fill="#F5B400"/>
<text x="140" y="90" font-family="Noto Sans Thai, sans-serif" font-size="46" font-weight="700" fill="#FFFFFF">ร้านนัฐภรณ์</text>
<text x="140" y="170" font-family="DejaVu Sans, sans-serif" font-size="20" fill="#FFFFFF">TEL 081-234-5678</text></svg>`;
const sign = () => sharp(Buffer.from(SVG)).png().toBuffer();

describe('text regions: colours, cleanup, erase', () => {
  it('finds background, text colour and the ink box', async () => {
    const { data, info } = await sharp(await sign()).extract({ left: 130, top: 145, width: 230, height: 35 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const c = analyzeColors(data, info.width, info.height);
    expect(c.backgroundColor).toEqual([14, 60, 140]);
    expect(Math.min(...c.textColor)).toBeGreaterThan(230);
    expect(c.ink!.x).toBeGreaterThan(5);
    expect(c.ink!.width).toBeLessThan(220);
    expect(c.ink!.height).toBeLessThan(25);
  });

  it('tidies Thai OCR spacing and sara am', () => {
    expect(tidyThaiOcr('ร้ า น นั ฐ ภ ร ณ์')).toBe('ร้านนัฐภรณ์');
    expect(tidyThaiOcr('รับทําป้าย ไวนิล สติกเกอร์')).toBe('รับทำป้าย ไวนิล สติกเกอร์');
    expect(tidyThaiOcr('TEL 081-234-5678\n\n')).toBe('TEL 081-234-5678');
  });

  it('push-pull fills holes smoothly from the surroundings', () => {
    const w = 20;
    const h = 1;
    const px = new Float32Array(w);
    const known = new Uint8Array(w).fill(1);
    for (let x = 0; x < w; x++) px[x] = x * 10; // ไล่ระดับ
    for (let x = 8; x < 12; x++) known[x] = 0;
    pushPullFill(px, known, w, h, 1);
    for (let x = 8; x < 12; x++) {
      expect(px[x]).toBeGreaterThan(50);
      expect(px[x]).toBeLessThan(150);
    }
  });

  it('erases text without dragging in nearby objects (logo stays, area becomes background)', async () => {
    const buf = await sign();
    const out = await eraseRegions(buf, [{ x: 136, y: 40, width: 250, height: 62 }, { x: 136, y: 150, width: 200, height: 26 }]);
    const area = await sharp(out).extract({ left: 140, top: 45, width: 240, height: 50 }).removeAlpha().raw().toBuffer();
    let maxd = 0;
    for (let i = 0; i < area.length; i += 3) maxd = Math.max(maxd, Math.abs(area[i]! - 14) + Math.abs(area[i + 1]! - 60) + Math.abs(area[i + 2]! - 140));
    expect(maxd).toBeLessThan(40);
    // โลโก้วงกลมเหลืองยังอยู่
    const logo = await sharp(out).extract({ left: 40, top: 95, width: 1, height: 1 }).raw().toBuffer();
    expect([...logo.subarray(0, 3)]).toEqual([245, 180, 0]);
    // ผ่าน image op ได้
    const viaOp = await applyOps(buf, [{ op: 'eraseRegions', rects: [{ x: 136, y: 150, width: 200, height: 26 }] }]);
    expect(viaOp.width).toBe(480);
  });
});

describe('OCR (Tesseract, real data)', () => {
  it('reads Latin digits exactly and detects lines', { timeout: 120_000 }, async () => {
    const buf = await sign();
    const r = await analyzeTextRegion(buf, { x: 130, y: 145, width: 230, height: 35 });
    expect(r.text.replace(/\s+/g, ' ')).toBe('TEL 081-234-5678');
    expect(r.confidence).toBeGreaterThan(60);
    const all = await detectTextRegions(buf);
    expect(all.some((x) => x.text.includes('081-234-5678'))).toBe(true);
  });
});
