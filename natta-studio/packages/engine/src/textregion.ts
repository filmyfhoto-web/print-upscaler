/**
 * แทนข้อความในภาพด้วยตัวอักษรจริง — ส่วนวิเคราะห์ภาพ (ทำในเครื่องทั้งหมด ไม่ส่งภาพออกภายนอก)
 *
 * ภาพความละเอียดต่ำ: ไม่มี AI ขยายภาพตัวไหนรับประกันว่าตัวอักษรเล็ก ๆ จะออกมาถูก (ข้อมูลไม่มีอยู่ในภาพ AI จึงเดา)
 * ทางที่คมและถูกต้องทุกตัวอักษรคือแทนด้วยเลเยอร์ข้อความจริง — ไฟล์นี้ช่วย 3 อย่าง:
 *  1. อ่านข้อความด้วย OCR (Tesseract, ภาษาไทย+อังกฤษ) เป็น "ข้อความตั้งต้น" ให้ผู้ใช้ตรวจ/แก้ (ไม่ใช้ผลอ่านโดยไม่ให้ผู้ใช้เห็น)
 *  2. หาสีตัวอักษร สีพื้น และกรอบหมึกจริงของข้อความในกรอบที่เลือก
 *  3. ลบข้อความเดิมออกจากภาพโดยระบายจากพื้นรอบ ๆ (push-pull) — ใช้ได้ดีกับพื้นสีเรียบ/ไล่สี ไม่เหมาะกับพื้นที่เป็นภาพถ่ายลายละเอียด
 */
import sharp from 'sharp';
import { ensureModel, getModelDir, onModelDirChange, serialQueue, type ModelSpec } from './models';

/** ข้อมูลภาษาของ Tesseract (tessdata_fast 4.1.0, Apache-2.0) — ตรึงเวอร์ชันและตรวจ SHA-256 */
export const TESSDATA_THA: ModelSpec = {
  id: 'tessdata-tha',
  name: 'Tesseract tessdata_fast ภาษาไทย 4.1.0 (Apache-2.0)',
  url: 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/tha.traineddata',
  sha256: '294227cc2d1292b0acb28d61d4115c88252b96d466ca90b417cf4cf0c67bf07c',
  bytes: 1_072_600,
  fileName: 'tha.traineddata',
};
export const TESSDATA_ENG: ModelSpec = {
  id: 'tessdata-eng',
  name: 'Tesseract tessdata_fast English 4.1.0 (Apache-2.0)',
  url: 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/eng.traineddata',
  sha256: '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2',
  bytes: 4_113_088,
  fileName: 'eng.traineddata',
};

export function ensureOcrData(): Promise<string[]> {
  return Promise.all([ensureModel(TESSDATA_THA), ensureModel(TESSDATA_ENG)]);
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Rgb = [number, number, number];

export interface TextRegion {
  /** กรอบที่วิเคราะห์ (พิกเซลของภาพ) */
  rect: Rect;
  /** กรอบหมึกของตัวอักษรจริงภายในกรอบ (พิกเซลของภาพ) — null ถ้าไม่พบตัวอักษร */
  ink: Rect | null;
  textColor: string;
  backgroundColor: string;
  /** ข้อความที่ OCR อ่านได้ (อาจผิด — ผู้ใช้ต้องตรวจเสมอ) */
  text: string;
  /** ความมั่นใจของ OCR 0–100 */
  confidence: number;
}

const hex = (c: Rgb) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
const dist2 = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const median = (v: number[]) => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1]!;
};
const medianColor = (px: Rgb[]): Rgb => [median(px.map((p) => p[0])), median(px.map((p) => p[1])), median(px.map((p) => p[2]))];

function clampRect(r: Rect, W: number, H: number): Rect {
  const x = Math.max(0, Math.min(W - 1, Math.floor(r.x)));
  const y = Math.max(0, Math.min(H - 1, Math.floor(r.y)));
  const x1 = Math.max(x + 1, Math.min(W, Math.ceil(r.x + r.width)));
  const y1 = Math.max(y + 1, Math.min(H, Math.ceil(r.y + r.height)));
  return { x, y, width: x1 - x, height: y1 - y };
}

/**
 * สีพื้น = ค่ากลางของขอบกรอบ, สีตัวอักษร = ค่ากลางของพิกเซลที่ต่างจากพื้นมากที่สุด,
 * หมึก = พิกเซลที่ใกล้สีตัวอักษรมากกว่าสีพื้น
 */
export function analyzeColors(rgb: Uint8Array | Buffer, w: number, h: number): { textColor: Rgb; backgroundColor: Rgb; ink: Rect | null } {
  const at = (x: number, y: number): Rgb => {
    const i = (y * w + x) * 3;
    return [rgb[i]!, rgb[i + 1]!, rgb[i + 2]!];
  };
  const border: Rgb[] = [];
  for (let x = 0; x < w; x++) border.push(at(x, 0), at(x, h - 1));
  for (let y = 1; y < h - 1; y++) border.push(at(0, y), at(w - 1, y));
  const bg = medianColor(border);
  const ds: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) ds.push(dist2(at(x, y), bg));
  const maxD = Math.max(...ds);
  if (maxD < 30 * 30) return { textColor: bg, backgroundColor: bg, ink: null };
  // พิกเซลที่ต่างจากพื้นมากที่สุด 10% แทนสีตัวอักษร (ตัวอักษรเล็ก/เบลอ ขอบปนสีพื้น จึงใช้เฉพาะแกนกลางเส้น)
  const cut = [...ds].sort((p, q) => q - p)[Math.max(0, Math.floor(ds.filter((d) => d > maxD * 0.15).length * 0.1))]!;
  const far: Rgb[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ds[y * w + x]! >= cut) far.push(at(x, y));
  const fg = medianColor(far);
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = at(x, y);
      if (dist2(p, fg) < dist2(p, bg) && ds[y * w + x]! > maxD * 0.15) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  return { textColor: fg, backgroundColor: bg, ink: x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 } };
}

// ---------- OCR ----------
type TessWorker = import('tesseract.js').Worker;
let worker: Promise<TessWorker> | null = null;
onModelDirChange(() => {
  const w = worker;
  worker = null;
  void w?.then((x) => x.terminate()).catch(() => undefined);
});
const ocrQueue = serialQueue();

async function getWorker(): Promise<TessWorker> {
  if (!worker) {
    worker = (async () => {
      await ensureOcrData();
      const T = await import('tesseract.js');
      const create = (T.createWorker ?? (T as unknown as { default: typeof T }).default.createWorker) as typeof T.createWorker;
      // langPath = โฟลเดอร์โมเดลในเครื่อง, ไม่ดาวน์โหลด/แคชเพิ่ม
      return create(['tha', 'eng'], 1, { langPath: getModelDir(), gzip: false, cacheMethod: 'none' });
    })().catch((e) => {
      worker = null;
      throw e;
    });
  }
  return worker;
}

/**
 * Tesseract ภาษาไทยมักเว้นวรรคระหว่างพยัญชนะ (เช่น "ร้ า น") — ลบช่องว่างระหว่างอักษรไทยถ้าเกิดถี่ผิดปกติ
 * (ภาษาไทยปกติเว้นวรรคเฉพาะระหว่างวลี)
 */
export function tidyThaiOcr(s: string): string {
  const thai = /[\u0E00-\u0E7F]/;
  return s
    .normalize('NFC')
    // นิคหิต + สระอา → สระอำ (OCR มักแยกเป็น 2 ตัว ทำให้ค้นหา/ตรวจคำผิดไม่เจอ)
    .replace(/ํา/g, 'ำ')
    .split('\n')
    .map((line) => {
      const parts = line.trim().split(/\s+/).filter(Boolean);
      if (parts.length < 2) return line.trim();
      const shortThai = parts.filter((p) => thai.test(p) && p.length <= 2).length;
      if (shortThai / parts.length < 0.5) return parts.join(' ');
      // รวมชิ้นสั้น ๆ ที่เป็นอักษรไทยติดกัน
      let out = parts[0]!;
      for (let i = 1; i < parts.length; i++) {
        const a = parts[i - 1]!;
        const b = parts[i]!;
        out += thai.test(a.slice(-1)) && thai.test(b[0]!) && (a.length <= 2 || b.length <= 2) ? b : ` ${b}`;
      }
      return out;
    })
    .filter((l) => l.length > 0)
    .join('\n');
}

/** เตรียมภาพสำหรับ OCR: ขาวดำ, ตัวอักษรเข้มบนพื้นสว่าง, ขยายให้ตัวอักษรสูงพอ, เติมขอบ */
async function ocrImage(region: Buffer, w: number, h: number, darkOnLight: boolean, inkH: number): Promise<Buffer> {
  const f = Math.max(1, Math.min(6, 48 / Math.max(4, inkH)));
  let p = sharp(region, { raw: { width: w, height: h, channels: 3 } })
    .resize(Math.round(w * f), Math.round(h * f), { kernel: 'lanczos3' })
    .greyscale()
    .normalise();
  if (!darkOnLight) p = p.negate({ alpha: false });
  return p.extend({ top: 16, bottom: 16, left: 16, right: 16, background: '#FFFFFF' }).png().toBuffer();
}

const lum = (c: Rgb) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

/** วิเคราะห์ข้อความในกรอบที่เลือก (สี กรอบหมึก และข้อความตั้งต้นจาก OCR) */
export async function analyzeTextRegion(input: Buffer, rect: Rect, opts: { ocr?: boolean } = {}): Promise<TextRegion> {
  const img = sharp(input, { limitInputPixels: false });
  const meta = await img.metadata();
  const W = meta.width ?? 0;
  const H = meta.height ?? 0;
  const r = clampRect(rect, W, H);
  // พื้นโปร่งใสถือเป็นสีขาว
  const { data } = await sharp(input, { limitInputPixels: false }).flatten({ background: '#FFFFFF' }).extract({ left: r.x, top: r.y, width: r.width, height: r.height }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const c = analyzeColors(data, r.width, r.height);
  const out: TextRegion = {
    rect: r,
    ink: c.ink ? { x: r.x + c.ink.x, y: r.y + c.ink.y, width: c.ink.width, height: c.ink.height } : null,
    textColor: hex(c.textColor),
    backgroundColor: hex(c.backgroundColor),
    text: '',
    confidence: 0,
  };
  if (opts.ocr !== false && c.ink) {
    const png = await ocrImage(data, r.width, r.height, lum(c.textColor) < lum(c.backgroundColor), c.ink.height);
    const res = await ocrQueue(async () => {
      const wk = await getWorker();
      await wk.setParameters({ tessedit_pageseg_mode: '6' as never, preserve_interword_spaces: '1' });
      return wk.recognize(png);
    });
    out.text = tidyThaiOcr(res.data.text ?? '');
    out.confidence = Math.round(res.data.confidence ?? 0);
  }
  return out;
}

/** หาบรรทัดข้อความทั้งภาพ (OCR) แล้ววิเคราะห์สีของแต่ละบรรทัด */
export async function detectTextRegions(input: Buffer, opts: { minConfidence?: number } = {}): Promise<TextRegion[]> {
  const meta = await sharp(input, { limitInputPixels: false }).metadata();
  const W = meta.width ?? 0;
  const H = meta.height ?? 0;
  const f = Math.max(1, Math.min(4, 2400 / Math.max(W, H)));
  const png = await sharp(input, { limitInputPixels: false })
    .flatten({ background: '#FFFFFF' })
    .resize(Math.round(W * f), Math.round(H * f), { kernel: 'lanczos3' })
    .greyscale()
    .normalise()
    .png()
    .toBuffer();
  const res = await ocrQueue(async () => {
    const wk = await getWorker();
    await wk.setParameters({ tessedit_pageseg_mode: '11' as never, preserve_interword_spaces: '1' });
    return wk.recognize(png, {}, { blocks: true });
  });
  type Line = { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } };
  const lines: Line[] = [];
  for (const b of res.data.blocks ?? []) for (const p of b.paragraphs ?? []) for (const l of p.lines ?? []) lines.push(l as Line);
  const min = opts.minConfidence ?? 30;
  const out: TextRegion[] = [];
  for (const l of lines) {
    const text = tidyThaiOcr(l.text ?? '');
    if (!text || l.confidence < min) continue;
    const bh = (l.bbox.y1 - l.bbox.y0) / f;
    if (bh < 4) continue;
    const pad = Math.max(2, bh * 0.25);
    const rect = clampRect({ x: l.bbox.x0 / f - pad, y: l.bbox.y0 / f - pad, width: (l.bbox.x1 - l.bbox.x0) / f + 2 * pad, height: bh + 2 * pad }, W, H);
    const region = await analyzeTextRegion(input, rect, { ocr: false });
    out.push({ ...region, text, confidence: Math.round(l.confidence) });
  }
  return out;
}

// ---------- ลบข้อความเดิม (ระบายจากพื้นรอบ ๆ) ----------

/**
 * เติมพิกเซลในมาสก์ด้วยวิธี push-pull: ย่อภาพเป็นปิรามิดโดยเฉลี่ยเฉพาะพิกเซลที่รู้ค่า แล้วขยายกลับเติมช่องว่าง
 * ได้ผลเนียนกับพื้นสีเรียบ/ไล่สี (ไม่สร้างลายใหม่)
 */
export function pushPullFill(px: Float32Array, known: Uint8Array, w: number, h: number, ch: number): void {
  type Level = { w: number; h: number; c: Float32Array; k: Float32Array };
  const levels: Level[] = [];
  const c0 = new Float32Array(px.length);
  const k0 = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (known[i]) {
      k0[i] = 1;
      for (let j = 0; j < ch; j++) c0[i * ch + j] = px[i * ch + j]!;
    }
  }
  levels.push({ w, h, c: c0, k: k0 });
  while (levels[levels.length - 1]!.w > 1 || levels[levels.length - 1]!.h > 1) {
    const L = levels[levels.length - 1]!;
    const nw = Math.max(1, Math.ceil(L.w / 2));
    const nh = Math.max(1, Math.ceil(L.h / 2));
    const c = new Float32Array(nw * nh * ch);
    const k = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++)
      for (let x = 0; x < nw; x++) {
        let ks = 0;
        const acc = new Array<number>(ch).fill(0);
        for (let dy = 0; dy < 2; dy++)
          for (let dx = 0; dx < 2; dx++) {
            const sx = x * 2 + dx;
            const sy = y * 2 + dy;
            if (sx >= L.w || sy >= L.h) continue;
            const si = sy * L.w + sx;
            const kk = L.k[si]!;
            ks += kk;
            for (let j = 0; j < ch; j++) acc[j]! += L.c[si * ch + j]! * kk;
          }
        const o = y * nw + x;
        if (ks > 0) for (let j = 0; j < ch; j++) c[o * ch + j] = acc[j]! / ks;
        k[o] = Math.min(1, ks);
      }
    levels.push({ w: nw, h: nh, c, k });
  }
  // ขยายกลับ: พิกเซลที่น้ำหนักไม่เต็มผสมกับค่าจากชั้นหยาบกว่า (bilinear)
  for (let li = levels.length - 2; li >= 0; li--) {
    const L = levels[li]!;
    const P = levels[li + 1]!;
    for (let y = 0; y < L.h; y++)
      for (let x = 0; x < L.w; x++) {
        const o = y * L.w + x;
        const kk = L.k[o]!;
        if (kk >= 1) continue;
        const fx = Math.min(P.w - 1, Math.max(0, (x + 0.5) / 2 - 0.5));
        const fy = Math.min(P.h - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const x1 = Math.min(P.w - 1, x0 + 1);
        const y1 = Math.min(P.h - 1, y0 + 1);
        const ax = fx - x0;
        const ay = fy - y0;
        for (let j = 0; j < ch; j++) {
          const v =
            P.c[(y0 * P.w + x0) * ch + j]! * (1 - ax) * (1 - ay) +
            P.c[(y0 * P.w + x1) * ch + j]! * ax * (1 - ay) +
            P.c[(y1 * P.w + x0) * ch + j]! * (1 - ax) * ay +
            P.c[(y1 * P.w + x1) * ch + j]! * ax * ay;
          L.c[o * ch + j] = L.c[o * ch + j]! * kk + v * (1 - kk);
        }
        L.k[o] = 1;
      }
  }
  for (let i = 0; i < w * h; i++) if (!known[i]) for (let j = 0; j < ch; j++) px[i * ch + j] = c0[i * ch + j]!;
}

/** ลบพื้นที่ในกรอบ (เช่น ข้อความเดิม) โดยระบายจากพื้นรอบ ๆ คืน PNG ขนาดเท่าเดิม */
export async function eraseRegions(input: Buffer, rects: Rect[]): Promise<Buffer> {
  const { data: raw, info } = await sharp(input, { limitInputPixels: false }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const ch = info.channels;
  if (!rects.length) return sharp(input, { limitInputPixels: false }).png().toBuffer();
  // ขยายกรอบ (ขอบตัวอักษรที่ฟุ้ง/เงาจากการขยายภาพ) แล้วลบทุกกรอบพร้อมกันเป็นมาสก์เดียว — กรอบที่ซ้อนกันจะไม่ใช้ตัวอักษรของกันและกันเป็น "พื้น"
  const rs = rects.map((r) => {
    const p = Math.max(2, Math.round(Math.min(r.width, r.height) * 0.12));
    return clampRect({ x: r.x - p, y: r.y - p, width: r.width + 2 * p, height: r.height + 2 * p }, W, H);
  });
  const ux0 = Math.min(...rs.map((r) => r.x));
  const uy0 = Math.min(...rs.map((r) => r.y));
  const ux1 = Math.max(...rs.map((r) => r.x + r.width));
  const uy1 = Math.max(...rs.map((r) => r.y + r.height));
  const m = Math.max(6, Math.round(Math.max(...rs.map((r) => Math.min(r.width, r.height))) * 0.5));
  const a = clampRect({ x: ux0 - m, y: uy0 - m, width: ux1 - ux0 + 2 * m, height: uy1 - uy0 + 2 * m }, W, H);
  const px = new Float32Array(a.width * a.height * ch);
  const known = new Uint8Array(a.width * a.height).fill(1);
  for (let y = 0; y < a.height; y++)
    for (let x = 0; x < a.width; x++) {
      const si = ((a.y + y) * W + a.x + x) * ch;
      const di = y * a.width + x;
      for (let j = 0; j < ch; j++) px[di * ch + j] = raw[si + j]!;
    }
  for (const r of rs) for (let y = r.y; y < r.y + r.height; y++) known.fill(0, (y - a.y) * a.width + (r.x - a.x), (y - a.y) * a.width + (r.x - a.x) + r.width);
  const mask = Uint8Array.from(known, (k) => 1 - k);
  // ใช้เป็น "พื้น" เฉพาะพิกเซลที่สีใกล้กับวงแหวนรอบกรอบ — วัตถุอื่นใกล้ ๆ (เช่น โลโก้) ไม่ไหลเข้ามาปน
  const ring: Rgb[] = [];
  for (let y = 0; y < a.height; y++)
    for (let x = 0; x < a.width; x++) {
      const di = y * a.width + x;
      if (!known[di]) continue;
      let near = false;
      for (let d = 1; d <= 3 && !near; d++)
        near = (x >= d && !known[di - d]) || (x + d < a.width && !known[di + d]) || (y >= d && !known[di - d * a.width]) || (y + d < a.height && !known[di + d * a.width]);
      if (near) ring.push([px[di * ch]!, px[di * ch + 1]!, px[di * ch + 2]!]);
    }
  if (ring.length) {
    const med = medianColor(ring);
    for (let i = 0; i < known.length; i++) if (known[i] && dist2([px[i * ch]!, px[i * ch + 1]!, px[i * ch + 2]!], med) > 70 * 70) known[i] = 0;
  }
  pushPullFill(px, known, a.width, a.height, ch);
  for (let y = 0; y < a.height; y++)
    for (let x = 0; x < a.width; x++) {
      const di = y * a.width + x;
      if (!mask[di]) continue;
      const si = ((a.y + y) * W + a.x + x) * ch;
      for (let j = 0; j < ch; j++) raw[si + j] = Math.round(px[di * ch + j]!);
    }
  return sharp(raw, { raw: { width: W, height: H, channels: ch }, limitInputPixels: false }).png().toBuffer();
}
