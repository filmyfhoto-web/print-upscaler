/// <reference path="./imagetracerjs.d.ts" />
/**
 * แปลงภาพ (โลโก้/ป้าย/กราฟิกสีเรียบ) เป็นเวกเตอร์ SVG จริง — ทำในเครื่อง ไม่มีค่าใช้จ่าย ไม่ส่งภาพออกภายนอก
 *
 * ขั้นตอน:
 *  1. ภาพเล็ก: ขยายด้วย AI (Real-ESRGAN) ก่อน เพื่อลบรอยแตก JPEG และได้ขอบคม → เส้นที่ลากได้เรียบกว่า
 *  2. หาชุดสีจาก "พื้นที่สีเรียบ" เท่านั้น (ไม่นับขอบที่สีปนกัน) — ป้องกันวงขอบสีกลาง ๆ รอบตัวอักษร/โลโก้
 *  3. ลากเส้นขอบแต่ละสีเป็น path (imagetracerjs, Unlicense)
 *
 * ข้อจำกัด (ระบุตามจริง): ได้ผลดีกับภาพสีเรียบไม่กี่สี (โลโก้ ตัวอักษรใหญ่ กราฟิก) — ภาพถ่าย/ไล่สีจะได้ path จำนวนมากและดูเป็นขั้นสี;
 * ตัวอักษรเล็กที่แตกในภาพเดิมจะได้รูปทรงตามที่แตก (ไม่ได้อ่านเป็นตัวอักษร) — ใช้ "แทนข้อความด้วยตัวอักษรจริง" แทน
 */
import sharp from 'sharp';
import { upscaleAi } from './superres';

interface Tracer {
  imagedataToSVG(img: { width: number; height: number; data: Uint8ClampedArray }, opts: Record<string, unknown>): string;
}
let tracer: Tracer | null = null;
async function getTracer(): Promise<Tracer> {
  if (!tracer) {
    const m = (await import('imagetracerjs')) as unknown as Tracer & { default?: Tracer };
    tracer = m.default ?? m;
  }
  return tracer;
}

export type VectorDetail = 'low' | 'medium' | 'high';

export interface VectorizeOptions {
  /** จำนวนสี 2–16 หรือ 0 = อัตโนมัติ (รวมสีที่ใกล้กัน) */
  colors?: number;
  detail?: VectorDetail;
  /** ลบพื้นหลัง (สีที่ติดขอบภาพมากที่สุด) ให้โปร่งใส */
  removeBackground?: boolean;
  /** ขยายด้วย AI ก่อนแปลง (ภาพเล็ก) — ค่าเริ่มต้น true */
  aiPrep?: boolean;
}

export interface VectorizeResult {
  svg: string;
  width: number;
  height: number;
  palette: string[];
  paths: number;
}

type Rgb = [number, number, number];
const d2 = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/** k-means แบบกำหนดผลได้ (เริ่มจาก k-means++ ที่ใช้ตัวสุ่มคงที่) */
export function kmeans(px: Rgb[], k: number, iters = 12): Rgb[] {
  if (px.length === 0) return [];
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const c: Rgb[] = [px[Math.floor(px.length / 2)]!];
  while (c.length < k) {
    const dist = px.map((p) => Math.min(...c.map((q) => d2(p, q))));
    const sum = dist.reduce((a, b) => a + b, 0);
    if (sum === 0) break;
    let r = rnd() * sum;
    let i = 0;
    for (; i < dist.length - 1 && r > dist[i]!; i++) r -= dist[i]!;
    c.push(px[i]!);
  }
  for (let it = 0; it < iters; it++) {
    const acc = c.map(() => [0, 0, 0, 0]);
    for (const p of px) {
      let bi = 0;
      let bd = Infinity;
      for (let j = 0; j < c.length; j++) {
        const dd = d2(p, c[j]!);
        if (dd < bd) {
          bd = dd;
          bi = j;
        }
      }
      const a = acc[bi]!;
      a[0]! += p[0];
      a[1]! += p[1];
      a[2]! += p[2];
      a[3]! += 1;
    }
    for (let j = 0; j < c.length; j++) if (acc[j]![3]) c[j] = [acc[j]![0]! / acc[j]![3]!, acc[j]![1]! / acc[j]![3]!, acc[j]![2]! / acc[j]![3]!];
  }
  return c;
}

/** รวมสีที่ใกล้กันมาก (ระยะ < minDist) — ใช้กับโหมดจำนวนสีอัตโนมัติ */
export function mergePalette(pal: Array<{ c: Rgb; n: number }>, minDist: number): Array<{ c: Rgb; n: number }> {
  const out = [...pal].sort((a, b) => b.n - a.n);
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++)
        if (d2(out[i]!.c, out[j]!.c) < minDist * minDist) {
          const a = out[i]!;
          const b = out[j]!;
          const n = a.n + b.n;
          out[i] = { c: [(a.c[0] * a.n + b.c[0] * b.n) / n, (a.c[1] * a.n + b.c[1] * b.n) / n, (a.c[2] * a.n + b.c[2] * b.n) / n], n };
          out.splice(j, 1);
          merged = true;
          break outer;
        }
  }
  return out;
}

/** ลดจำนวนสีเหลือ n โดยรวมคู่ที่ใกล้กันที่สุดทีละคู่ (เฉลี่ยตามจำนวนพิกเซล) — สีที่ต่างกันมากจะถูกเก็บไว้ */
export function reducePalette(pal: Array<{ c: Rgb; n: number }>, n: number): Array<{ c: Rgb; n: number }> {
  const out = [...pal];
  while (out.length > Math.max(1, n)) {
    let bi = 0;
    let bj = 1;
    let bd = Infinity;
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) {
        const dd = d2(out[i]!.c, out[j]!.c);
        if (dd < bd) {
          bd = dd;
          bi = i;
          bj = j;
        }
      }
    const a = out[bi]!;
    const b = out[bj]!;
    const m = a.n + b.n || 1;
    out[bi] = { c: [(a.c[0] * a.n + b.c[0] * b.n) / m, (a.c[1] * a.n + b.c[1] * b.n) / m, (a.c[2] * a.n + b.c[2] * b.n) / m], n: a.n + b.n };
    out.splice(bj, 1);
  }
  return out.sort((x, y) => y.n - x.n);
}

/**
 * สีจากพื้นที่เรียบ (ไม่ใช่ขอบ) ของภาพ RGBA — พิกเซลโปร่งใสไม่นับ
 * ตรวจความเรียบในรัศมี r พิกเซล: วงขอบบาง ๆ (เช่น ขอบมืดที่เกิดจากการขยายภาพ) จะไม่ถูกนับเป็นสีจริง
 */
function flatPixels(data: Buffer, w: number, h: number, r = 3, maxSamples = 60000): Rgb[] {
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / maxSamples)));
  const out: Rgb[] = [];
  const at = (x: number, y: number) => (y * w + x) * 4;
  const offs: Array<[number, number]> = [];
  for (let d = 1; d <= r; d++) offs.push([d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, -d], [d, -d], [-d, d]);
  for (let y = r; y < h - r; y += step)
    for (let x = r; x < w - r; x += step) {
      const i = at(x, y);
      if (data[i + 3]! < 128) continue;
      let flat = true;
      for (const [dx, dy] of offs) {
        const j = at(x + dx, y + dy);
        if (Math.abs(data[i]! - data[j]!) + Math.abs(data[i + 1]! - data[j + 1]!) + Math.abs(data[i + 2]! - data[j + 2]!) >= 24) {
          flat = false;
          break;
        }
      }
      if (flat) out.push([data[i]!, data[i + 1]!, data[i + 2]!]);
    }
  return out;
}

/**
 * จัดพิกเซลเข้าสีในชุดสี แล้วกรองแบบเสียงข้างมาก 3×3 — ลบจุด/ขอบสีเพี้ยนบาง ๆ (เช่น ขอบสีเหลืองจากการบีบอัด JPEG)
 * คืนภาพ RGBA ที่มีแต่สีในชุดสีเท่านั้น
 */
export function quantizeDespeckle(data: Uint8Array, w: number, h: number, pal: Rgb[], passes = 2): Uint8ClampedArray {
  const idx = new Uint8Array(w * h);
  const T = 255; // โปร่งใส
  // คู่สีทั้งหมด: พิกเซลขอบที่เป็น "สีผสม" ของสองสี (อยู่บนเส้นตรงระหว่างสองสีนั้น) ต้องได้หนึ่งในสองสีนั้น
  // ไม่ใช่สีที่สามที่บังเอิญใกล้กว่า (เช่น ขอบตัวอักษรขาวบนพื้นน้ำเงินที่ JPEG ทำให้อมเหลือง แล้วกลายเป็นเส้นสีเหลือง)
  const pairs: Array<{ a: number; b: number; d: Rgb; len2: number }> = [];
  for (let a = 0; a < pal.length; a++)
    for (let b = a + 1; b < pal.length; b++) {
      const d: Rgb = [pal[b]![0] - pal[a]![0], pal[b]![1] - pal[a]![1], pal[b]![2] - pal[a]![2]];
      pairs.push({ a, b, d, len2: d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1 });
    }
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    if (data[i + 3]! < 128) {
      idx[p] = T;
      continue;
    }
    const r = data[i]!;
    const g = data[i + 1]!;
    const bl = data[i + 2]!;
    let bi = 0;
    let bd = Infinity;
    for (let j = 0; j < pal.length; j++) {
      const c = pal[j]!;
      const dd = (r - c[0]) ** 2 + (g - c[1]) ** 2 + (bl - c[2]) ** 2;
      if (dd < bd) {
        bd = dd;
        bi = j;
      }
    }
    if (bd > 400 && pairs.length > 1) {
      // หาคู่สีที่อธิบายพิกเซลนี้ได้ดีที่สุด (ระยะถึงเส้นตรงระหว่างสองสี)
      let best = -1;
      let bestT = 0;
      let bestD = bd * 0.36;
      for (let k = 0; k < pairs.length; k++) {
        const q = pairs[k]!;
        if (q.a === bi || q.b === bi) continue;
        const o = pal[q.a]!;
        const t = Math.min(1, Math.max(0, ((r - o[0]) * q.d[0] + (g - o[1]) * q.d[1] + (bl - o[2]) * q.d[2]) / q.len2));
        const dd = (r - o[0] - t * q.d[0]) ** 2 + (g - o[1] - t * q.d[1]) ** 2 + (bl - o[2] - t * q.d[2]) ** 2;
        if (dd < bestD) {
          bestD = dd;
          best = k;
          bestT = t;
        }
      }
      if (best >= 0) bi = bestT < 0.5 ? pairs[best]!.a : pairs[best]!.b;
    }
    idx[p] = bi;
  }
  const cnt = new Uint16Array(256);
  for (let pass = 0; pass < passes; pass++) {
    const src = idx.slice();
    let changed = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const me = src[y * w + x]!;
        const seen: number[] = [];
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            const v = src[yy * w + xx]!;
            if (cnt[v]++ === 0) seen.push(v);
          }
        // สีนี้มีไม่เกิน 2 จุดใน 3×3 (รวมตัวเอง) = จุดรบกวน/ขอบบาง → ใช้สีที่มากที่สุดรอบ ๆ
        if (cnt[me]! <= 2) {
          let best = me;
          for (const v of seen) if (cnt[v]! > cnt[best]!) best = v;
          if (best !== me) {
            idx[y * w + x] = best;
            changed++;
          }
        }
        for (const v of seen) cnt[v] = 0;
      }
    if (!changed) break;
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    const v = idx[p]!;
    if (v === T) continue;
    const c = pal[v]!;
    out[p * 4] = c[0];
    out[p * 4 + 1] = c[1];
    out[p * 4 + 2] = c[2];
    out[p * 4 + 3] = 255;
  }
  return out;
}

const DETAIL: Record<VectorDetail, { pathomit: number; ltres: number; qtres: number; maxSide: number }> = {
  low: { pathomit: 24, ltres: 2, qtres: 2, maxSide: 1200 },
  medium: { pathomit: 10, ltres: 1, qtres: 1, maxSide: 1800 },
  high: { pathomit: 4, ltres: 0.5, qtres: 0.5, maxSide: 2400 },
};

export async function vectorizeImage(input: Buffer, opts: VectorizeOptions = {}): Promise<VectorizeResult> {
  const meta = await sharp(input, { limitInputPixels: false }).metadata();
  const W = meta.width ?? 0;
  const H = meta.height ?? 0;
  if (!W || !H) throw new Error('อ่านขนาดภาพไม่ได้');
  const det = DETAIL[opts.detail ?? 'medium'];
  // 1) เตรียมภาพ: ภาพเล็กขยายด้วย AI (ล้างรอยแตก JPEG) ภาพใหญ่ย่อลงให้ลากเส้นได้เร็ว
  let src = input;
  const longSide = Math.max(W, H);
  if ((opts.aiPrep ?? true) && longSide < det.maxSide / 2 && W * H <= 1_000_000) {
    const s = Math.min(4, det.maxSide / longSide);
    src = await upscaleAi(input, { scale: s, strength: 1 });
  }
  const pm = await sharp(src, { limitInputPixels: false }).metadata();
  // ภาพใหญ่ย่อลง · ภาพเล็กที่ไม่ได้ขยายด้วย AI ขยายแบบนุ่ม (ถึง ×4) ให้เส้นบางมีพื้นที่สีเรียบพอหาสีได้
  const pLong = Math.max(pm.width ?? 1, pm.height ?? 1);
  const k = src === input ? Math.min(4, Math.max(1, det.maxSide / 2 / pLong), det.maxSide / pLong) : Math.min(1, det.maxSide / pLong);
  const tw = Math.round((pm.width ?? 1) * k);
  const th = Math.round((pm.height ?? 1) * k);
  const { data } = await sharp(src, { limitInputPixels: false }).resize(tw, th, { kernel: 'lanczos3' }).median(3).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  // 2) ชุดสีจากพื้นที่เรียบ
  // รัศมีตรวจความเรียบตามขนาดภาพ (ภาพเล็ก: ตัวอักษรเส้นบาง ใช้รัศมีเล็ก ไม่อย่างนั้นสีตัวอักษรจะหายจากชุดสี)
  let flat = flatPixels(data, tw, th, Math.max(1, Math.min(6, Math.round(Math.min(tw, th) / 130))));
  if (flat.length < 50) {
    flat = [];
    for (let i = 0; i < data.length; i += 4 * 7) if (data[i + 3]! >= 128) flat.push([data[i]!, data[i + 1]!, data[i + 2]!]);
  }
  const want = opts.colors && opts.colors >= 2 ? Math.min(16, Math.round(opts.colors)) : 0;
  let pal = kmeans(flat, Math.max(want, 12));
  const counts = pal.map(() => 0);
  for (const p of flat) {
    let bi = 0;
    let bd = Infinity;
    pal.forEach((q, j) => {
      const dd = d2(p, q);
      if (dd < bd) {
        bd = dd;
        bi = j;
      }
    });
    counts[bi]!++;
  }
  let weighted = pal.map((c, i) => ({ c, n: counts[i]! })).filter((x) => x.n > 0);
  // อัตโนมัติ: รวมสีที่ใกล้กัน และตัดสีที่มีน้อยมาก (จุดรบกวน)
  // จำนวนสีที่เลือกเอง: รวมสีที่แทบเหมือนกัน แล้วรวมคู่ที่ใกล้สุดจนเหลือตามที่ขอ (ภาพมีสีจริงน้อยกว่าที่ขอได้)
  weighted = want ? reducePalette(mergePalette(weighted, 20).filter((x) => x.n >= flat.length * 0.0005), want) : mergePalette(weighted, 48).filter((x) => x.n >= flat.length * 0.002);
  pal = weighted.map((x) => x.c);

  // พื้นหลัง = สีของพิกเซลขอบภาพส่วนใหญ่
  const border: number[] = pal.map(() => 0);
  const nearest = (r: number, g: number, b: number) => {
    let bi = 0;
    let bd = Infinity;
    pal.forEach((q, j) => {
      const dd = d2([r, g, b], q);
      if (dd < bd) {
        bd = dd;
        bi = j;
      }
    });
    return bi;
  };
  for (let x = 0; x < tw; x++) for (const y of [0, th - 1]) border[nearest(data[(y * tw + x) * 4]!, data[(y * tw + x) * 4 + 1]!, data[(y * tw + x) * 4 + 2]!)]!++;
  for (let y = 0; y < th; y++) for (const x of [0, tw - 1]) border[nearest(data[(y * tw + x) * 4]!, data[(y * tw + x) * 4 + 1]!, data[(y * tw + x) * 4 + 2]!)]!++;
  const bgIdx = border.indexOf(Math.max(...border));

  // 3) จัดพิกเซลเข้าชุดสี + ลบจุดรบกวน แล้วลากเส้น (colorquantcycles 1 = ใช้ชุดสีของเราตรง ๆ ไม่เฉลี่ยสีใหม่)
  pal = pal.map((c) => [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])] as Rgb);
  const clean = quantizeDespeckle(data, tw, th, pal);
  const svgRaw = (await getTracer()).imagedataToSVG(
    { width: tw, height: th, data: clean },
    {
      pal: pal.map((c) => ({ r: c[0], g: c[1], b: c[2], a: 255 })),
      colorsampling: 0,
      colorquantcycles: 1,
      numberofcolors: pal.length,
      pathomit: det.pathomit,
      ltres: det.ltres,
      qtres: det.qtres,
      rightangleenhance: true,
      strokewidth: 1,
      roundcoords: 2,
      blurradius: 0,
      scale: W / tw,
      viewbox: true,
      desc: false,
    },
  );
  // ลบพื้นหลัง: ตัด path ที่เป็นสีพื้น
  const bg = pal[bgIdx]!;
  const bgRgb = `rgb(${Math.round(bg[0])},${Math.round(bg[1])},${Math.round(bg[2])})`;
  let body = svgRaw.replace(/<svg[^>]*>/, '').replace('</svg>', '');
  if (opts.removeBackground) body = body.replace(new RegExp(`<path[^>]*fill="${bgRgb.replace(/[()]/g, '\\$&')}"[^>]*/>`, 'g'), '');
  // path ที่โปร่งใสทั้งหมด (opacity 0) ไม่ต้องเก็บ
  body = body.replace(/<path[^>]*opacity="0"[^>]*\/>/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" shape-rendering="geometricPrecision">${body}</svg>`;
  return { svg, width: W, height: H, palette: pal.map(hex), paths: (svg.match(/<path/g) ?? []).length };
}
