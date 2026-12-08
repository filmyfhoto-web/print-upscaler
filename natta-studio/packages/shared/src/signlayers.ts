/**
 * แยกงานจาก ChatGPT เป็นเลเยอร์ที่แก้ไขได้ (คล้ายวิธีทำงานของโปรแกรมทำป้ายทั่วไป แต่เขียนขึ้นใหม่ทั้งหมด)
 *
 *   ภาพต้นแบบ (มีตัวอักษรจาก AI)  →  ใช้เป็น "ต้นแบบจาก AI" (ซ่อน/ล็อกไว้เทียบ) + หาตำแหน่งตัวอักษรด้วย OCR ในเครื่อง
 *   ภาพฉากหลังไม่มีตัวอักษร        →  ฉากหลังจริงของงาน (ให้ ChatGPT ลบตัวอักษรเอง หรือโปรแกรมลบในเครื่องบนพื้นเรียบ)
 *   ข้อความลูกค้า                  →  เลเยอร์ตัวอักษรจริง วางตรงตำแหน่ง/ขนาดเดิม สีและเส้นขอบเดาจากภาพ (แก้ต่อได้ทุกค่า)
 *
 * กฎข้อ 7: ตัวอักษรบนงานเป็นข้อความที่ลูกค้าพิมพ์ทุกตัว — OCR ใช้หา "ตำแหน่ง" เท่านั้น
 * ถ้าไม่มีข้อความลูกค้า จะใช้ข้อความที่ OCR อ่านได้เป็นค่าตั้งต้น และแจ้งให้ตรวจทุกตัว
 */
import { createEmptyDocument, newId, type DesignDocument, type ImageLayer, type Layer, type TextLayer } from './document';
import { normalizeThai } from './thai';
import { buildTextReplacement, imageRectToDocMm, type PxRect } from './textreplace';
import { SIGN_BRIEF_TEXT_MAX_LINES, SIGN_JOB_TYPES, ratioLabel, signCoverImageLayer, type SignImageInput } from './signbrief';

/** ข้อความที่พบในภาพต้นแบบ (จาก OCR ในเครื่อง) */
export interface DesignTextRegion {
  /** กรอบหมึกของตัวอักษร (พิกเซลของภาพต้นแบบ) */
  ink: PxRect;
  text: string;
  confidence: number;
  textColor: string;
  backgroundColor: string;
}

export type TextMatchStatus = 'matched' | 'guessed' | 'placed' | 'ocr';

export interface TextPlacement {
  /** ข้อความที่จะใส่จริง */
  text: string;
  /** ลำดับบรรทัดของลูกค้า (-1 = มาจาก OCR เพราะไม่มีข้อความลูกค้า) */
  lineIndex: number;
  /** ตำแหน่งในภาพต้นแบบ — null = ไม่พบ วางในพื้นที่ปลอดภัยให้ลากเอง */
  ink: PxRect | null;
  status: TextMatchStatus;
  /** ความเหมือนระหว่างข้อความลูกค้ากับที่ OCR อ่านได้ (0–1) */
  score: number;
  textColor: string | null;
  backgroundColor: string | null;
}

const clean = (t: string) => normalizeThai(t).replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase();

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const chars = Array.from(s);
  if (chars.length === 1) m.set(chars[0]!, 1);
  for (let i = 0; i < chars.length - 1; i++) {
    const k = chars[i]! + chars[i + 1]!;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** ความเหมือนของข้อความ (Dice ของคู่ตัวอักษร ไม่สนช่องว่าง/เครื่องหมาย) 0–1 */
export function textSimilarity(a: string, b: string): number {
  const x = clean(a);
  const y = clean(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const A = bigrams(x);
  const B = bigrams(y);
  let inter = 0;
  let total = 0;
  for (const v of A.values()) total += v;
  for (const v of B.values()) total += v;
  for (const [k, v] of A) inter += Math.min(v, B.get(k) ?? 0);
  return total ? (2 * inter) / total : 0;
}

const union = (rs: PxRect[]): PxRect => {
  const x0 = Math.min(...rs.map((r) => r.x));
  const y0 = Math.min(...rs.map((r) => r.y));
  const x1 = Math.max(...rs.map((r) => r.x + r.width));
  const y1 = Math.max(...rs.map((r) => r.y + r.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
};

interface Candidate {
  members: number[];
  ink: PxRect;
  text: string;
}

/** OCR มักตัดหนึ่งบรรทัดเป็นหลายคำ — รวมคำที่อยู่แถวเดียวกันและชิดกันเป็นตัวเลือกเพิ่ม */
function candidates(regions: DesignTextRegion[]): Candidate[] {
  const out: Candidate[] = regions.map((r, i) => ({ members: [i], ink: r.ink, text: r.text }));
  const order = regions.map((_, i) => i).sort((a, b) => regions[a]!.ink.x - regions[b]!.ink.x);
  for (let s = 0; s < order.length; s++) {
    let members = [order[s]!];
    for (let t = s + 1; t < order.length && members.length < 8; t++) {
      const cur = union(members.map((m) => regions[m]!.ink));
      const nx = regions[order[t]!]!.ink;
      const overlap = Math.min(cur.y + cur.height, nx.y + nx.height) - Math.max(cur.y, nx.y);
      const sameRow = overlap > 0.5 * Math.min(cur.height, nx.height);
      const gap = nx.x - (cur.x + cur.width);
      if (!sameRow || gap > 1.5 * cur.height) continue;
      members = [...members, order[t]!];
      out.push({ members, ink: union(members.map((m) => regions[m]!.ink)), text: members.map((m) => regions[m]!.text).join(' ') });
    }
  }
  return out;
}

const readingOrder = (a: PxRect, b: PxRect) => (Math.abs(a.y - b.y) < Math.min(a.height, b.height) * 0.5 ? a.x - b.x : a.y - b.y);

/**
 * จับคู่ข้อความลูกค้ากับตำแหน่งตัวอักษรในภาพต้นแบบ
 * 1) คู่ที่ข้อความเหมือนกันพอ (≥ 0.35) → matched
 * 2) บรรทัดที่เหลือ → กรอบข้อความที่เหลือ (ใหญ่พอ) ตามลำดับการอ่าน → guessed (ร้านตรวจตำแหน่ง)
 * 3) ที่ยังเหลือ → placed (วางในพื้นที่ปลอดภัย ให้ลากเอง)
 * ไม่มีข้อความลูกค้า → ใช้ข้อความจาก OCR (status 'ocr' ต้องตรวจทุกตัว)
 */
export function matchTextRegions(regions: DesignTextRegion[], lines: string[], imageHeight: number): TextPlacement[] {
  const minH = imageHeight * 0.02;
  const usable = regions.filter((r) => r.ink.width > 0 && r.ink.height > 0);
  const lineList = lines.map((t) => t.trim()).filter(Boolean).slice(0, SIGN_BRIEF_TEXT_MAX_LINES);
  if (!lineList.length) {
    return usable
      .filter((r) => r.ink.height >= minH && clean(r.text).length > 0)
      .sort((a, b) => readingOrder(a.ink, b.ink))
      .slice(0, SIGN_BRIEF_TEXT_MAX_LINES)
      .map((r) => ({ text: r.text.trim(), lineIndex: -1, ink: r.ink, status: 'ocr' as const, score: r.confidence / 100, textColor: r.textColor, backgroundColor: r.backgroundColor }));
  }
  const cands = candidates(usable);
  const pairs: Array<{ li: number; ci: number; score: number }> = [];
  lineList.forEach((t, li) => cands.forEach((c, ci) => {
    const score = textSimilarity(t, c.text);
    if (score >= 0.35) pairs.push({ li, ci, score });
  }));
  // คะแนนสูงก่อน; คะแนนเท่ากันเลือกกรอบที่รวมคำมากกว่า (ครอบทั้งบรรทัด)
  pairs.sort((a, b) => b.score - a.score || cands[b.ci]!.members.length - cands[a.ci]!.members.length);
  const usedRegion = new Set<number>();
  const result = new Map<number, TextPlacement>();
  const colors = (members: number[]) => {
    const biggest = members.reduce((m, i) => (usable[i]!.ink.width * usable[i]!.ink.height > usable[m]!.ink.width * usable[m]!.ink.height ? i : m), members[0]!);
    return { textColor: usable[biggest]!.textColor, backgroundColor: usable[biggest]!.backgroundColor };
  };
  for (const p of pairs) {
    if (result.has(p.li)) continue;
    const c = cands[p.ci]!;
    if (c.members.some((m) => usedRegion.has(m))) continue;
    c.members.forEach((m) => usedRegion.add(m));
    result.set(p.li, { text: lineList[p.li]!, lineIndex: p.li, ink: c.ink, status: 'matched', score: Math.round(p.score * 100) / 100, ...colors(c.members) });
  }
  const leftovers = usable
    .map((r, i) => ({ r, i }))
    .filter(({ r, i }) => !usedRegion.has(i) && r.ink.height >= minH)
    .sort((a, b) => readingOrder(a.r.ink, b.r.ink));
  // คำที่อยู่แถวเดียวกันและชิดกัน (ระยะเว้นวรรค) → รวมเป็นกรอบเดียว (หนึ่งบรรทัดของลูกค้า)
  // ป้ายที่อยู่แถวเดียวกันแต่ห่างกัน (เช่น ชื่อเมนูใต้จานแต่ละใบ) ต้องแยกกัน
  const rows: Array<{ ink: PxRect; members: number[] }> = [];
  for (const { r, i } of leftovers) {
    const last = rows[rows.length - 1];
    if (last) {
      const overlap = Math.min(last.ink.y + last.ink.height, r.ink.y + r.ink.height) - Math.max(last.ink.y, r.ink.y);
      const minHt = Math.min(last.ink.height, r.ink.height);
      const gap = Math.max(r.ink.x - (last.ink.x + last.ink.width), last.ink.x - (r.ink.x + r.ink.width));
      if (overlap > 0.5 * minHt && gap < 0.8 * minHt) {
        last.ink = union([last.ink, r.ink]);
        last.members.push(i);
        continue;
      }
    }
    rows.push({ ink: r.ink, members: [i] });
  }
  // หัวเรื่อง (บรรทัดแรก) มักเป็นตัวอักษรที่ใหญ่ที่สุดในภาพ
  if (!result.has(0) && rows.length) {
    const tallest = rows.reduce((m, r) => (r.ink.height > m.ink.height ? r : m), rows[0]!);
    rows.splice(rows.indexOf(tallest), 1);
    result.set(0, { text: lineList[0]!, lineIndex: 0, ink: tallest.ink, status: 'guessed', score: 0, ...colors(tallest.members) });
  }
  let ri = 0;
  return lineList.map((t, li) => {
    const done = result.get(li);
    if (done) return done;
    const row = rows[ri++];
    if (row) return { text: t, lineIndex: li, ink: row.ink, status: 'guessed' as const, score: 0, ...colors(row.members) };
    return { text: t, lineIndex: li, ink: null, status: 'placed' as const, score: 0, textColor: null, backgroundColor: null };
  });
}

/**
 * หาตำแหน่งตัวอักษรจากความต่างของภาพต้นแบบ (มีตัวอักษร) กับภาพฉากหลัง (ไม่มีตัวอักษร)
 * แม่นกว่า OCR มากกับตัวอักษรป้ายที่มีขอบหนา/ไล่สี — ภาพทั้งสองต้องย่อเป็นขนาดเดียวกันก่อน (ย่อ = เบลอลดรายละเอียดที่ AI วาดต่างเล็กน้อย)
 * คืนกรอบเป็นพิกเซลของภาพที่ส่งมา เรียงตามลำดับการอ่าน
 */
export function detectTextBoxesByDiff(withText: ArrayLike<number>, clean: ArrayLike<number>, w: number, h: number, opts: { threshold?: number } = {}): PxRect[] {
  const T = opts.threshold ?? 70;
  const n = w * h;
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = i * 4;
    d[i] = Math.max(Math.abs(withText[a]! - clean[a]!), Math.abs(withText[a + 1]! - clean[a + 1]!), Math.abs(withText[a + 2]! - clean[a + 2]!));
  }
  // เบลอ 3×3 ตัดจุดรบกวนเล็ก ๆ
  const m = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += d[(y + dy) * w + x + dx]!;
      if (s / 9 > T) m[y * w + x] = 1;
    }
  // ขยายแนวนอนเพื่อรวมตัวอักษรเป็นคำ/บรรทัด
  const rx = Math.max(2, Math.round(Math.min(w, h) * 0.02));
  const ry = Math.max(1, Math.round(rx / 3));
  const dil = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    let run = -1e9;
    for (let x = 0; x < w; x++) {
      if (m[y * w + x]) run = x;
      if (x - run <= rx) dil[y * w + x] = 1;
    }
    run = 1e9;
    for (let x = w - 1; x >= 0; x--) {
      if (m[y * w + x]) run = x;
      if (run - x <= rx) dil[y * w + x] = 1;
    }
  }
  const dil2 = new Uint8Array(n);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!dil[y * w + x]) continue;
      for (let dy = -ry; dy <= ry; dy++) {
        const yy = y + dy;
        if (yy >= 0 && yy < h) dil2[yy * w + x] = 1;
      }
    }
  // ชิ้นส่วนที่ต่อกัน
  const seen = new Uint8Array(n);
  const boxes: Array<PxRect & { ink: number }> = [];
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!dil2[i] || seen[i]) continue;
    let x0 = w, y0 = h, x1 = -1, y1 = -1, ink = 0, ix0 = w, iy0 = h, ix1 = -1, iy1 = -1;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const j = stack.pop()!;
      const x = j % w;
      const y = (j - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (m[j]) {
        ink++;
        if (x < ix0) ix0 = x;
        if (x > ix1) ix1 = x;
        if (y < iy0) iy0 = y;
        if (y > iy1) iy1 = y;
      }
      const nb = [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, y > 0 ? j - w : -1, y < h - 1 ? j + w : -1];
      for (const k of nb) if (k >= 0 && dil2[k] && !seen[k]) {
        seen[k] = 1;
        stack.push(k);
      }
    }
    if (ink === 0) continue;
    const bw = ix1 - ix0 + 1;
    const bh = iy1 - iy0 + 1;
    // ตัวอักษร: สูงพอ ไม่ใหญ่เกิน ค่อนข้างกว้าง และมีหมึกหนาแน่นพอ (ตัดส่วนที่ AI วาดต่างเป็นก้อนใหญ่)
    if (bh < h * 0.03 || bh > h * 0.6 || bw < bh * 0.6) continue;
    if (bw * bh > n * 0.35) continue;
    const density = ink / (bw * bh);
    if (density < 0.12) continue;
    boxes.push({ x: ix0, y: iy0, width: bw, height: bh, ink });
  }
  return boxes.sort((a, b) => readingOrder(a, b)).map(({ x, y, width, height }) => ({ x, y, width, height }));
}

/** สีเฉลี่ยของพื้นในกรอบ (จากภาพฉากหลังที่ไม่มีตัวอักษร) */
export function averageColor(rgba: ArrayLike<number>): string {
  let r = 0, g = 0, b = 0, c = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3]! < 128) continue;
    r += rgba[i]!;
    g += rgba[i + 1]!;
    b += rgba[i + 2]!;
    c++;
  }
  return c ? toHex(r / c, g / c, b / c) : '#FFFFFF';
}

// ---------- สีตัวอักษร / เส้นขอบ จากพิกเซลจริง ----------

const hex2 = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0').toUpperCase();
const toHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
export function parseHex(c: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})/i.exec(c.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
export function luminance(c: [number, number, number]): number {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}

export interface TextColorGuess {
  fill: string;
  /** เส้นขอบ ชั้นนอกสุดก่อน (ratio = ความหนาเทียบความสูงตัวอักษร) — ว่าง = ไม่มีขอบชัด */
  strokes: Array<{ color: string; ratio: number }>;
}

/**
 * เดาสีตัวอักษรและเส้นขอบ (สูงสุด 2 ชั้น) จากพิกเซลในกรอบตัวอักษร (RGBA ของกรอบนั้น)
 * - จัดกลุ่มสี (ช่องละ 32 ระดับ แล้วรวมสีใกล้กัน) ตัดสีที่ใกล้พื้นหลังออก
 * - วัด "ความลึก" ของแต่ละสี = ระยะเฉลี่ยถึงพื้นหลัง: สีที่ตื้นสุดคือขอบชั้นนอก สีที่ลึกสุดคือเนื้อตัวอักษร
 */
export function guessTextColors(rgba: ArrayLike<number>, width: number, height: number, backgroundColor: string): TextColorGuess {
  const bg = parseHex(backgroundColor) ?? [255, 255, 255];
  const n = width * height;
  const label = new Int32Array(n).fill(-1);
  const sums = new Map<number, { r: number; g: number; b: number; count: number }>();
  const depth = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let qh = 0;
  let qt = 0;
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4]!;
    const g = rgba[i * 4 + 1]!;
    const b = rgba[i * 4 + 2]!;
    if (rgba[i * 4 + 3]! < 128 || dist([r, g, b], bg) < 60) {
      depth[i] = 0;
      queue[qt++] = i;
      continue;
    }
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    label[i] = key;
    const s = sums.get(key) ?? { r: 0, g: 0, b: 0, count: 0 };
    s.r += r;
    s.g += g;
    s.b += b;
    s.count++;
    sums.set(key, s);
  }
  // ระยะถึงพื้นหลัง (BFS หลายจุดเริ่ม) — ขอบกรอบภาพนับเป็นพื้นหลังด้วย
  for (let i = 0; i < n; i++) {
    const x = i % width;
    const y = (i - x) / width;
    if (depth[i]! < 0 && (x === 0 || y === 0 || x === width - 1 || y === height - 1)) {
      depth[i] = 1;
      queue[qt++] = i;
    }
  }
  while (qh < qt) {
    const j = queue[qh++]!;
    const x = j % width;
    const y = (j - x) / width;
    const nb = [x > 0 ? j - 1 : -1, x < width - 1 ? j + 1 : -1, y > 0 ? j - width : -1, y < height - 1 ? j + width : -1];
    for (const k of nb) if (k >= 0 && depth[k]! < 0) {
      depth[k] = depth[j]! + 1;
      queue[qt++] = k;
    }
  }
  const keyDepth = new Map<number, number>();
  for (let i = 0; i < n; i++) if (label[i]! >= 0) keyDepth.set(label[i]!, (keyDepth.get(label[i]!) ?? 0) + depth[i]!);
  const groups: Array<{ c: number[]; count: number; depth: number }> = [];
  for (const [key, s] of [...sums.entries()].sort((a, b) => b[1].count - a[1].count)) {
    const c = [s.r / s.count, s.g / s.count, s.b / s.count];
    const dsum = keyDepth.get(key) ?? 0;
    const g = groups.find((q) => dist(q.c, c) < 70);
    if (g) {
      const t = g.count + s.count;
      g.c = g.c.map((v, k) => (v * g.count + c[k]! * s.count) / t);
      g.depth += dsum;
      g.count = t;
    } else groups.push({ c, count: s.count, depth: dsum });
  }
  const ink = groups
    .filter((g) => g.count >= n * 0.02)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .map((g) => ({ ...g, mean: g.depth / g.count }))
    .sort((a, b) => a.mean - b.mean);
  const hx = (g: { c: number[] }) => toHex(g.c[0]!, g.c[1]!, g.c[2]!);
  if (!ink.length) return { fill: '#FFFFFF', strokes: [] };
  const inner = ink[ink.length - 1]!;
  // ชั้นที่ความลึกไม่ต่างจากเนื้อตัวอักษร = ไล่สีของตัวอักษรเอง ไม่ใช่ขอบ
  const outerLayers = ink.slice(0, -1).filter((g) => g.mean < inner.mean * 0.7);
  if (!outerLayers.length) return { fill: hx(ink.reduce((m, g) => (g.count > m.count ? g : m), ink[0]!)), strokes: [] };
  const ratios = outerLayers.length >= 2 ? [0.16, 0.09] : [0.09];
  return { fill: hx(inner), strokes: outerLayers.slice(0, 2).map((g, i) => ({ color: hx(g), ratio: ratios[i]! })) };
}

/** เส้นขอบสำรองเมื่อไม่มีข้อมูลพิกเซล: ตัวอักษรสว่าง → ขอบเข้ม, ตัวอักษรเข้ม → ขอบขาว */
export function fallbackTextColors(textColor: string | null, backgroundColor: string | null): TextColorGuess {
  const fill = parseHex(textColor ?? '') ?? [255, 255, 255];
  const bg = parseHex(backgroundColor ?? '') ?? [16, 42, 67];
  const light = luminance(fill) > 0.45;
  const stroke = light ? toHex(bg[0] * 0.35, bg[1] * 0.35, bg[2] * 0.35) : '#FFFFFF';
  return { fill: toHex(fill[0], fill[1], fill[2]), strokes: [{ color: stroke, ratio: 0.08 }] };
}

// ---------- ประกอบเป็นงาน ----------

export interface LayeredTextInput {
  placement: TextPlacement;
  colors: TextColorGuess;
  fontFamily: string;
  fontWeight: number;
  /** ขนาดข้อความวัดจากฟอนต์จริง (em) */
  measure: { widthEm: number; heightEm: number };
}

export interface LayeredSignInput {
  name: string;
  jobType: string;
  widthMm: number;
  heightMm: number;
  dpi: number;
  /** ภาพฉากหลังที่ไม่มีตัวอักษร */
  background: SignImageInput;
  /** ภาพต้นแบบที่มีตัวอักษร (ตำแหน่งข้อความอ้างอิงภาพนี้) — ซ่อนไว้เทียบ */
  draft: SignImageInput | null;
  texts: LayeredTextInput[];
  /** องค์ประกอบเพิ่ม (เช่น อาหาร/สินค้าที่ตัดพื้นแล้ว) */
  elements?: Array<SignImageInput & { name: string }>;
}

/**
 * ตัวอักษรที่วางตามภาพ AI อาจกว้างเกินป้ายหรือเลยขอบตัด (เช่น ภาพ AI ถูกครอปให้เท่าสัดส่วนป้าย)
 * → ย่อให้พอดีความกว้างงาน (คงจุดกึ่งกลาง) แล้วเลื่อนเข้ามาในขอบตัด — ตัวอักษรไม่หายตอนตัดงาน
 */
function fitInsideTrim(layer: TextLayer, W: number, H: number): void {
  const f = Math.min(1, W / layer.width, H / layer.height);
  if (f < 1) {
    const cx = layer.x + layer.width / 2;
    const cy = layer.y + layer.height / 2;
    layer.fontSize = Math.round(layer.fontSize * f * 100) / 100;
    layer.width *= f;
    layer.height *= f;
    layer.x = cx - layer.width / 2;
    layer.y = cy - layer.height / 2;
  }
  layer.x = Math.min(Math.max(layer.x, 0), W - layer.width);
  layer.y = Math.min(Math.max(layer.y, 0), H - layer.height);
}

export function buildLayeredSignDocument(input: LayeredSignInput): DesignDocument {
  const job = SIGN_JOB_TYPES.find((j) => j.id === input.jobType) ?? SIGN_JOB_TYPES[0]!;
  const W = input.widthMm;
  const H = input.heightMm;
  const bleed = job.bleedMm;
  const safe = Math.min(job.safeMm, Math.min(W, H) * 0.2);
  const doc = createEmptyDocument(input.name, W, H, Math.max(72, Math.min(1200, Math.round(input.dpi))), bleed, safe);
  const bg = signCoverImageLayer(input.background, W, H, bleed, 'ฉากหลัง (ไม่มีตัวอักษร)');
  const layers: Layer[] = [bg];
  const ref: ImageLayer = input.draft ? signCoverImageLayer(input.draft, W, H, bleed, 'ต้นแบบจาก AI (ซ่อนไว้เทียบ)', { visible: false, role: 'graphic' }) : bg;
  if (input.draft) layers.push(ref);

  (input.elements ?? []).forEach((el, i) => {
    const h = (H - 2 * safe) * 0.45;
    const w = (h * el.naturalWidth) / el.naturalHeight;
    layers.push({
      id: newId('img'),
      name: `องค์ประกอบ · ${el.name}`,
      role: 'graphic',
      type: 'image',
      src: el.src,
      naturalWidth: el.naturalWidth,
      naturalHeight: el.naturalHeight,
      x: Math.min(W - safe - w, safe + i * w * 0.6),
      y: H - safe - h,
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      flipX: false,
      flipY: false,
      preserveOriginal: false,
      cornerRadius: 0,
      mask: 'none',
    } as ImageLayer);
  });

  const free: LayeredTextInput[] = [];
  const required: string[] = [];
  for (const t of input.texts) {
    const p = t.placement;
    if (!p.text.trim()) continue;
    if (p.lineIndex >= 0) required.push(p.text);
    if (!p.ink) {
      free.push(t);
      continue;
    }
    const sr = t.colors.strokes[0]?.ratio ?? 0;
    const [layer] = buildTextReplacement({
      image: ref,
      ink: p.ink,
      text: p.text,
      textColor: t.colors.fill,
      backgroundColor: p.backgroundColor ?? '#FFFFFF',
      fontFamily: t.fontFamily,
      fontWeight: t.fontWeight,
      // เส้นขอบกินพื้นที่รอบตัวอักษร → ลดขนาดตัวอักษรให้กรอบรวมขอบเท่าของเดิม
      measure: { widthEm: t.measure.widthEm + 2 * sr, heightEm: t.measure.heightEm + 2 * sr },
      cover: false,
    }) as [TextLayer];
    fitInsideTrim(layer, W, H);
    const mm = (layer.fontSize * 25.4) / 72;
    layer.name = `ตัวอักษร · ${p.text.split('\n')[0]!.slice(0, 24)}`;
    layer.strokes = t.colors.strokes.map((st) => ({ color: st.color, width: Math.round(Math.max(0.2, st.ratio * mm) * 100) / 100 }));
    layer.shadow = { color: 'rgba(0,0,0,0.35)', blur: Math.round(mm * 0.06 * 100) / 100, offsetX: Math.round(mm * 0.02 * 100) / 100, offsetY: Math.round(mm * 0.035 * 100) / 100 };
    layers.push(layer);
  }
  // ข้อความที่หาตำแหน่งไม่ได้ → เรียงในพื้นที่ปลอดภัยด้านบน ให้ร้านลากเอง
  let y = safe;
  for (const t of free) {
    const mm = Math.min((H - 2 * safe) * 0.12, ((W - 2 * safe) / Math.max(4, normalizeThai(t.placement.text).length)) * 1.4);
    const lh = mm * 1.3;
    const strokes = t.colors.strokes.length ? t.colors.strokes : [{ color: '#102A43', ratio: 0.08 }];
    layers.push({
      id: newId('txt'),
      name: `ตัวอักษร · ${t.placement.text.slice(0, 24)} (วางเอง)`,
      role: 'text',
      type: 'text',
      text: t.placement.text,
      fontFamily: t.fontFamily,
      fontSize: Math.round(((mm * 72) / 25.4) * 10) / 10,
      fontWeight: t.fontWeight,
      fontStyle: 'normal',
      fill: t.colors.fill,
      textAlign: 'center',
      lineHeight: 1.2,
      charSpacing: 0,
      underline: false,
      strokes: strokes.map((st) => ({ color: st.color, width: Math.round(Math.max(0.2, st.ratio * mm) * 100) / 100 })),
      curve: 0,
      x: safe,
      y,
      width: W - 2 * safe,
      height: lh,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      flipX: false,
      flipY: false,
      shadow: null,
    } as TextLayer);
    y += lh;
  }
  if (required.length) doc.requiredTexts = required;
  doc.layers = layers;
  return doc;
}

/** ข้อความสั่ง ChatGPT ให้ลบตัวอักษรออกจากภาพต้นแบบ (ได้ฉากหลังจริงของงาน) */
export const SIGN_REMOVE_TEXT_PROMPT = [
  'Edit the attached image: remove ALL text, letters, numbers and words from it (Thai and English).',
  'Keep everything else EXACTLY the same — same composition, same objects and food, same colors, same lighting, same aspect ratio and size.',
  'Where text was, continue the background naturally (gradient, pattern or texture). Keep the empty text panels/ribbons/badges themselves, just without letters.',
  'Do not add anything new. Do not crop. Output one image.',
].join('\n');

/** ข้อความสั่ง ChatGPT สร้างองค์ประกอบเดี่ยวบนพื้นขาว (เพื่อให้โปรแกรมตัดพื้นในเครื่องได้สะอาด) */
export function signElementPrompt(subject: string): string {
  const s = subject.trim() || 'the main product';
  return [
    `Create a single isolated element: ${s}.`,
    'Photorealistic, appetizing/commercial product photography style, sharp focus, soft studio lighting.',
    'Place it alone on a PURE WHITE (#FFFFFF) flat background, centered, fully visible with margin, no shadow on the background, no props, no text, no logo, no border.',
    'Square image.',
  ].join('\n');
}

export type LayerEditKind = 'background' | 'element';

/** คำสั่งให้ AI ปรับภาพของเลเยอร์ (ใช้ทั้ง AI ของร้านและคัดลอกไป ChatGPT) — ห้ามเติมตัวอักษรเสมอ */
export function layerEditPrompt(instruction: string, kind: LayerEditKind): string {
  const guide =
    kind === 'element'
      ? 'Keep it a single isolated element on a pure white (#FFFFFF) background, same framing.'
      : 'Keep the same overall composition, framing and aspect ratio unless the instruction says otherwise.';
  return `Edit this image: ${instruction.trim().replace(/\s+/g, ' ').slice(0, 1500)}. ${guide} Photorealistic, high quality, print-ready. Do not add any text, letters, numbers or logos.`;
}

/**
 * ผู้ให้บริการภาพ AI สร้างได้เฉพาะสัดส่วนมาตรฐาน (เช่น 3:2) แต่ป้ายจริงมักยาวกว่ามาก (เช่น 5:1)
 * → สั่งให้ AI วางงานทั้งหมดไว้ใน "แถบกลาง" ที่มีสัดส่วนเท่าป้าย แล้วเซิร์ฟเวอร์ครอปแถบนั้นออกมา
 * (ไม่อย่างนั้นตัวอักษร/องค์ประกอบอาจหลุดขอบเมื่อครอปให้พอดีป้าย)
 */
export function signCanvasBand(canvasAspect: number, targetAspect: number): { instruction: string; band: number } {
  if (!(canvasAspect > 0) || !(targetAspect > 0) || Math.abs(Math.log(targetAspect / canvasAspect)) < Math.log(1.12)) return { instruction: '', band: 1 };
  const wider = targetAspect > canvasAspect;
  const band = wider ? canvasAspect / targetAspect : targetAspect / canvasAspect;
  const pct = Math.round(band * 100);
  const ratio = ratioLabel(targetAspect * 1000, 1000);
  const instruction = wider
    ? `IMPORTANT LAYOUT: the real sign is ${ratio}, much wider than this canvas. Compose the ENTIRE design (all text, the main subject, every element and its margins) inside ONE full-width horizontal band centred vertically, only ${pct}% of the canvas height. Above and below that band just continue the background plainly with nothing important — that area will be cut off.`
    : `IMPORTANT LAYOUT: the real sign is ${ratio}, much taller than this canvas. Compose the ENTIRE design (all text, the main subject, every element and its margins) inside ONE full-height vertical band centred horizontally, only ${pct}% of the canvas width. Left and right of that band just continue the background plainly with nothing important — that area will be cut off.`;
  return { instruction, band };
}

/** กรอบครอปกลางภาพให้ได้สัดส่วนเป้าหมาย (พิกเซลเต็ม ไม่ย่อ/ขยาย) */
export function centerCropBox(w: number, h: number, targetAspect: number): { left: number; top: number; width: number; height: number } {
  if (w / h > targetAspect) {
    const width = Math.max(1, Math.min(w, Math.round(h * targetAspect)));
    return { left: Math.floor((w - width) / 2), top: 0, width, height: h };
  }
  const height = Math.max(1, Math.min(h, Math.round(w / targetAspect)));
  return { left: 0, top: Math.floor((h - height) / 2), width: w, height };
}

/** สัดส่วนพื้นที่หน้างานที่ภาพนี้ปกคลุม (0–1, ไม่คิดการหมุน) */
export function pageCoverage(l: Pick<Layer, 'x' | 'y' | 'width' | 'height'>, pageW: number, pageH: number): number {
  if (!(pageW > 0) || !(pageH > 0)) return 0;
  const w = Math.max(0, Math.min(l.x + l.width, pageW) - Math.max(l.x, 0));
  const h = Math.max(0, Math.min(l.y + l.height, pageH) - Math.max(l.y, 0));
  return (w * h) / (pageW * pageH);
}

export interface LayerEditTarget {
  layer: ImageLayer;
  /** เหตุที่เลือกภาพนี้ — 'role' = เลเยอร์พื้นหลังจริง, 'cover' = ภาพใหญ่ที่คลุมหน้างาน, 'selected' = ภาพที่เลือกอยู่ */
  via: 'role' | 'cover' | 'selected';
}

/**
 * หาภาพที่จะให้ AI ปรับ "พื้นหลัง":
 * เลือกพื้นหลังจริงที่เลือกอยู่ → เลเยอร์ role=background → ภาพที่คลุมหน้างาน ≥60% (ล่างสุดก่อน — เช่นภาพป้ายทั้งใบที่วางเข้ามา) → ภาพที่เลือกอยู่
 * (เดิมรับเฉพาะ role=background ทำให้ภาพที่วางเข้ามาเองขึ้น "ยังไม่มีพื้นหลัง" และปุ่มกดไม่ได้)
 */
export function pickBackgroundTarget(layers: Layer[], pageW: number, pageH: number, selected: Layer | null): LayerEditTarget | null {
  const sel = selected?.type === 'image' && selected.visible ? selected : null;
  if (sel?.role === 'background') return { layer: sel, via: 'role' };
  const images = layers.filter((l): l is ImageLayer => l.type === 'image' && l.visible);
  const bg = images.find((l) => l.role === 'background');
  if (bg) return { layer: bg, via: 'role' };
  const cover = images.find((l) => pageCoverage(l, pageW, pageH) >= 0.6);
  if (cover) return { layer: cover, via: 'cover' };
  return sel ? { layer: sel, via: 'selected' } : null;
}
