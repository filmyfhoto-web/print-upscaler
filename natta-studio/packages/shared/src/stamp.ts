/**
 * ตรายาง: สร้างงานตรายางกลม/วงรี/สี่เหลี่ยม เป็นเลเยอร์จริงทั้งหมด (ข้อความแก้ได้ เส้นเป็นรูปทรงเวกเตอร์)
 * - ข้อความรอบวง: วางทีละกลุ่มอักษร (สระ/วรรณยุกต์ติดกับพยัญชนะเสมอ) ตามความยาวโค้งจริงของวงกลม/วงรี
 * - ไฟล์ทำบล็อก: กลับด้านซ้าย-ขวา และเปลี่ยนทุกอย่างเป็นสีดำบนพื้นขาว
 * การวัดความกว้างตัวอักษรใช้ฟอนต์จริงจากฝั่งแอป (ส่งฟังก์ชัน measure เข้ามา)
 */
import { createEmptyDocument, newId, parseDocument, type DesignDocument, type Layer, type ShapeLayer, type TextLayer } from './document';
import { mmToPt } from './units';

export type StampShape = 'round' | 'oval' | 'rect';
export type StampBorder = 'single' | 'double';

export interface StampPreset {
  id: string;
  label: string;
  shape: StampShape;
  widthMm: number;
  heightMm: number;
}

export const STAMP_PRESETS: StampPreset[] = [
  { id: 'round-30', label: 'กลม 3 ซม.', shape: 'round', widthMm: 30, heightMm: 30 },
  { id: 'round-38', label: 'กลม 3.8 ซม.', shape: 'round', widthMm: 38, heightMm: 38 },
  { id: 'round-42', label: 'กลม 4.2 ซม.', shape: 'round', widthMm: 42, heightMm: 42 },
  { id: 'round-50', label: 'กลม 5 ซม.', shape: 'round', widthMm: 50, heightMm: 50 },
  { id: 'oval-50x30', label: 'วงรี 5×3 ซม.', shape: 'oval', widthMm: 50, heightMm: 30 },
  { id: 'oval-60x40', label: 'วงรี 6×4 ซม.', shape: 'oval', widthMm: 60, heightMm: 40 },
  { id: 'rect-50x20', label: 'สี่เหลี่ยม 5×2 ซม.', shape: 'rect', widthMm: 50, heightMm: 20 },
  { id: 'rect-60x30', label: 'สี่เหลี่ยม 6×3 ซม.', shape: 'rect', widthMm: 60, heightMm: 30 },
  { id: 'rect-70x40', label: 'สี่เหลี่ยม 7×4 ซม.', shape: 'rect', widthMm: 70, heightMm: 40 },
];

export const STAMP_INKS = [
  { id: 'blue', label: 'น้ำเงิน', color: '#1F3A93' },
  { id: 'red', label: 'แดง', color: '#C62828' },
  { id: 'black', label: 'ดำ', color: '#111111' },
  { id: 'purple', label: 'ม่วง', color: '#5B2C83' },
];

/** ความกว้างข้อความ (มม.) ที่ขนาดตัวอักษร fontMm */
export type MeasureFn = (text: string, fontMm: number) => number;

export interface StampInput {
  name: string;
  shape: StampShape;
  widthMm: number;
  heightMm: number;
  border: StampBorder;
  /** ข้อความโค้งด้านบน (กลม/วงรี) */
  topText: string;
  /** ข้อความโค้งด้านล่าง (กลม/วงรี) */
  bottomText: string;
  /** ข้อความกลาง (หลายบรรทัด) */
  centerLines: string[];
  /** ดาวคั่นระหว่างข้อความบนและล่าง */
  stars: boolean;
  fontFamily: string;
  fontWeight: number;
  color: string;
  measure: MeasureFn;
}

const LINE = 0.6; // ความหนาเส้นขอบ (มม.)
const LINE_THIN = 0.35;

/** แยกเป็นกลุ่มอักษร (สระบน/ล่าง วรรณยุกต์ ติดกับพยัญชนะ) */
export function graphemes(s: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: 'grapheme' }) => { segment(t: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) return Array.from(new Seg('th', { granularity: 'grapheme' }).segment(s), (x) => x.segment);
  // สำรอง: รวมอักขระประกอบของไทยเข้ากับตัวก่อนหน้า
  const out: string[] = [];
  for (const ch of s) {
    if (out.length && /[ัิ-ฺ็-๎]/.test(ch)) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/** ตัวอย่างจุดบนวงรี (มุม t จาก -π ถึง π, y ลง) พร้อมความยาวโค้งสะสม */
function ellipseSampler(rx: number, ry: number) {
  const N = 2048;
  const ts: number[] = [];
  const s: number[] = [0];
  for (let i = 0; i <= N; i++) ts.push(-Math.PI + (2 * Math.PI * i) / N);
  for (let i = 1; i <= N; i++) {
    const a = ts[i - 1]!;
    const b = ts[i]!;
    s.push(s[i - 1]! + Math.hypot(rx * (Math.cos(b) - Math.cos(a)), ry * (Math.sin(b) - Math.sin(a))));
  }
  const total = s[N]!;
  /** ความยาวโค้ง ณ มุม t */
  const arcAt = (t: number) => {
    const f = ((t + Math.PI) / (2 * Math.PI)) * N;
    const i = Math.max(0, Math.min(N - 1, Math.floor(f)));
    return s[i]! + (s[i + 1]! - s[i]!) * (f - i);
  };
  /** มุม t ที่ความยาวโค้ง (วนรอบได้) */
  const tAt = (arc: number) => {
    let a = ((arc % total) + total) % total;
    let lo = 0;
    let hi = N;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (s[mid]! <= a) lo = mid;
      else hi = mid;
    }
    const f = (a - s[lo]!) / Math.max(1e-9, s[lo + 1]! - s[lo]!);
    return ts[lo]! + (ts[lo + 1]! - ts[lo]!) * f;
  };
  return { total, arcAt, tAt };
}

function shapeLayer(name: string, shape: 'ellipse' | 'rect' | 'path', cx: number, cy: number, w: number, h: number, color: string, strokeWidth: number, fill: string | null = null, path?: string): ShapeLayer {
  return {
    id: newId('shp'),
    name,
    role: 'graphic',
    type: 'shape',
    shape,
    x: cx - w / 2,
    y: cy - h / 2,
    width: w,
    height: h,
    rotation: 0,
    opacity: 1,
    locked: false,
    visible: true,
    flipX: false,
    flipY: false,
    shadow: null,
    fill,
    stroke: strokeWidth > 0 ? color : null,
    strokeWidth,
    strokeDash: null,
    cornerRadius: 0,
    ...(path ? { path } : {}),
  } as ShapeLayer;
}

function textLayer(name: string, text: string, cx: number, cy: number, w: number, fontMm: number, rotation: number, inp: StampInput): TextLayer {
  const h = fontMm * 1.3;
  return {
    id: newId('txt'),
    name,
    role: 'text',
    type: 'text',
    text,
    x: cx - w / 2,
    y: cy - h / 2,
    width: w,
    height: h,
    rotation: Math.round(rotation * 100) / 100,
    opacity: 1,
    locked: false,
    visible: true,
    flipX: false,
    flipY: false,
    shadow: null,
    fontFamily: inp.fontFamily,
    fontSize: Math.round(mmToPt(fontMm) * 100) / 100,
    fontWeight: inp.fontWeight,
    fontStyle: 'normal',
    fill: inp.color,
    textAlign: 'center',
    lineHeight: 1,
    charSpacing: 0,
    underline: false,
    strokes: [],
    curve: 0,
  };
}

/** ความยาวโค้งที่ข้อความใช้ (มม.) ที่ขนาดตัวอักษร fontMm */
function arcLength(text: string, fontMm: number, inp: StampInput): number {
  return graphemes(text.trim()).reduce((a, g) => a + inp.measure(g, fontMm) + fontMm * 0.08, 0);
}

/** วางข้อความรอบวงรีที่รัศมี rx/ry — top: กึ่งกลางด้านบน อ่านตามเข็ม, bottom: กึ่งกลางด้านล่าง อ่านซ้าย→ขวา ตัวตั้งตรง */
function arcText(text: string, where: 'top' | 'bottom', cx: number, cy: number, rx: number, ry: number, fontMm: number, maxSpanRatio: number, inp: StampInput, out: Layer[]): number {
  const gs = graphemes(text.trim());
  if (!gs.length) return fontMm;
  const E = ellipseSampler(rx, ry);
  const track = fontMm * 0.08;
  let f = fontMm;
  let widths = gs.map((g) => inp.measure(g, f) + track);
  let total = widths.reduce((a, b) => a + b, 0);
  const maxArc = E.total * maxSpanRatio;
  if (total > maxArc) {
    // ข้อความยาวเกินโค้งที่มี → ลดขนาดตัวอักษรให้พอดี
    f = (fontMm * maxArc) / total;
    widths = gs.map((g) => inp.measure(g, f) + track * (f / fontMm));
    total = widths.reduce((a, b) => a + b, 0);
  }
  const centerT = where === 'top' ? -Math.PI / 2 : Math.PI / 2;
  const c0 = E.arcAt(centerT);
  // ด้านบน: ซ้าย→ขวา = ความยาวโค้งเพิ่มขึ้น (ตามเข็ม) · ด้านล่าง: ซ้าย→ขวา = ความยาวโค้งลดลง
  const dir = where === 'top' ? 1 : -1;
  let acc = -total / 2;
  gs.forEach((g, i) => {
    const mid = acc + widths[i]! / 2;
    acc += widths[i]!;
    if (!g.trim()) return;
    const t = E.tAt(c0 + dir * mid);
    const x = cx + rx * Math.cos(t);
    const y = cy + ry * Math.sin(t);
    // ทิศสัมผัสของวงรี → มุมหมุนตัวอักษร
    const tx = -rx * Math.sin(t);
    const ty = ry * Math.cos(t);
    let ang = (Math.atan2(ty, tx) * 180) / Math.PI;
    if (where === 'bottom') ang += 180;
    out.push(textLayer(`ข้อความ${where === 'top' ? 'บน' : 'ล่าง'} ${i + 1}`, g, x, y, widths[i]! * 1.6 + f * 0.4, f, ang, inp));
  });
  return f;
}

/** ขนาดตัวอักษรใหญ่สุดที่ทุกบรรทัดกว้างไม่เกิน maxW และสูงรวมไม่เกิน maxH */
function fitLines(lines: string[], maxW: number, maxH: number, inp: StampInput, start: number): number {
  const n = Math.max(1, lines.length);
  let f = Math.min(start, maxH / (n * 1.25));
  for (const l of lines) {
    const w = inp.measure(l, f);
    if (w > maxW) f = (f * maxW) / w;
  }
  return Math.max(0.8, f);
}

export function buildStamp(inp: StampInput): DesignDocument {
  const W = inp.shape === 'round' ? Math.max(inp.widthMm, inp.heightMm) : inp.widthMm;
  const H = inp.shape === 'round' ? W : inp.heightMm;
  if (!(W >= 10 && H >= 8)) throw new Error('ขนาดตรายางเล็กเกินไป');
  const pad = 1; // ขอบงานรอบตรายาง
  const doc = createEmptyDocument(inp.name, W + 2 * pad, H + 2 * pad, 600, 0); // ทำบล็อกตรายางใช้ความละเอียดสูง
  doc.safeMm = 0;
  const cx = pad + W / 2;
  const cy = pad + H / 2;
  const L: Layer[] = [];
  const lines = inp.centerLines.map((s) => s.trim()).filter(Boolean);

  if (inp.shape === 'rect') {
    L.push(shapeLayer('กรอบนอก', 'rect', cx, cy, W - LINE, H - LINE, inp.color, LINE));
    let inset = LINE + 0.6;
    if (inp.border === 'double') {
      L.push(shapeLayer('กรอบใน', 'rect', cx, cy, W - 2 * inset - LINE_THIN, H - 2 * inset - LINE_THIN, inp.color, LINE_THIN));
      inset += LINE_THIN + 0.8;
    }
    const all = [inp.topText.trim(), ...lines, inp.bottomText.trim()].filter(Boolean);
    const f = fitLines(all, W - 2 * inset - 2, H - 2 * inset - 1, inp, H * 0.28);
    const lh = f * 1.25;
    all.forEach((l, i) => L.push(textLayer(`บรรทัด ${i + 1}`, l, cx, cy + (i - (all.length - 1) / 2) * lh, W - 2 * inset, f, 0, inp)));
  } else {
    const rx = W / 2;
    const ry = H / 2;
    L.push(shapeLayer('วงนอก', 'ellipse', cx, cy, W - LINE, H - LINE, inp.color, LINE));
    let r = LINE + 0.5;
    if (inp.border === 'double') {
      L.push(shapeLayer('วงนอกเส้นที่สอง', 'ellipse', cx, cy, W - 2 * r - LINE_THIN, H - 2 * r - LINE_THIN, inp.color, LINE_THIN));
      r += LINE_THIN + 0.4;
    }
    // แถบข้อความรอบวง
    const band = Math.max(3, Math.min(rx, ry) * 0.28);
    const hasArc = !!(inp.topText.trim() || inp.bottomText.trim());
    let innerR = r;
    if (hasArc) {
      const mid = r + band / 2;
      const fArc = band * 0.62;
      // แบ่งเส้นรอบวงให้ข้อความบน/ล่าง (สัดส่วนของรอบวง) ไม่ให้ชนกันหรือชนดาวที่ด้านข้าง
      const perim = ellipseSampler(rx - mid, ry - mid).total;
      const hasTop = !!inp.topText.trim();
      const hasBottom = !!inp.bottomText.trim();
      const stars = inp.stars && hasTop && hasBottom;
      // ช่องว่างที่ด้านข้างแต่ละฝั่ง: มีดาว = ความกว้างดาว + ระยะห่าง
      const sideGap = ((stars ? fArc * 1.9 : fArc * 0.9) / perim);
      let topMax = 0.62;
      let bottomMax = 0.5 - sideGap;
      if (hasTop && hasBottom) {
        const room = 1 - 2 * sideGap; // รวมบน+ล่าง
        const bottomNeed = Math.min(arcLength(inp.bottomText, fArc, inp) / perim, room * 0.45);
        topMax = Math.min(0.62, room - bottomNeed);
        if (stars) topMax = Math.min(topMax, 0.5 - sideGap);
      }
      const fTop = hasTop ? arcText(inp.topText, 'top', cx, cy, rx - mid, ry - mid, fArc, topMax, inp, L) : fArc;
      // ข้อความล่างไม่ใหญ่กว่าข้อความบนมากเกินไป (ให้ดูเป็นชุดเดียวกัน)
      const fBottom = Math.min(fArc, Math.max(fTop, fArc * 0.75));
      if (hasTop) {
        const topUsed = arcLength(inp.topText, fTop, inp) / perim;
        bottomMax = stars ? 0.5 - sideGap : Math.min(0.5, 1 - 2 * sideGap - topUsed);
      }
      arcText(inp.bottomText, 'bottom', cx, cy, rx - mid, ry - mid, fBottom, Math.max(0.12, bottomMax), inp, L);
      if (inp.stars && inp.topText.trim() && inp.bottomText.trim()) {
        for (const side of [-1, 1]) {
          const ex = cx + side * (rx - mid);
          L.push(textLayer('ดาว', '★', ex, cy, fArc * 1.4, fArc * 0.75, 0, inp));
        }
      }
      innerR = r + band;
      L.push(shapeLayer('วงใน', 'ellipse', cx, cy, W - 2 * innerR, H - 2 * innerR, inp.color, LINE_THIN));
      innerR += 0.8;
    }
    if (lines.length) {
      // พื้นที่ข้อความกลาง: สี่เหลี่ยมในวงรีด้านใน
      const irx = rx - innerR;
      const iry = ry - innerR;
      const n = lines.length;
      const maxH = 2 * iry * 0.8;
      let f = Math.min(iry * 0.62, maxH / (n * 1.25));
      const lh0 = () => f * 1.25;
      // ความกว้างที่ใช้ได้ของแต่ละบรรทัดตามตำแหน่งในวงรี
      for (let k = 0; k < 3; k++)
        lines.forEach((l, i) => {
          const y = (i - (n - 1) / 2) * lh0();
          const yEdge = Math.min(iry * 0.98, Math.abs(y) + f * 0.6);
          const half = irx * Math.sqrt(Math.max(0, 1 - (yEdge / iry) ** 2));
          const w = inp.measure(l, f);
          if (w > 2 * half * 0.92) f = (f * 2 * half * 0.92) / w;
        });
      f = Math.max(0.8, f);
      lines.forEach((l, i) => L.push(textLayer(`ข้อความกลาง ${i + 1}`, l, cx, cy + (i - (n - 1) / 2) * f * 1.25, 2 * irx, f, 0, inp)));
    }
  }
  doc.layers = L;
  return parseDocument(doc);
}

/** ไฟล์ทำบล็อกตรายาง: กลับด้านซ้าย-ขวา ทุกอย่างสีดำ พื้นขาว */
export function mirrorStampForBlock(doc: DesignDocument): DesignDocument {
  const W = doc.size.widthMm;
  const black = (f: unknown) => (typeof f === 'string' ? '#000000' : f);
  const flip = (l: Layer): Layer => {
    const base = { ...l, x: W - l.x - l.width, rotation: -l.rotation, flipX: !l.flipX } as Layer;
    if (base.type === 'text') return { ...base, fill: '#000000', strokes: base.strokes.map((s) => ({ ...s, color: '#000000' })) } as Layer;
    if (base.type === 'shape') return { ...base, fill: black(base.fill), stroke: base.stroke ? '#000000' : null } as Layer;
    if (base.type === 'group') return { ...base, children: base.children.map((c) => flip({ ...c, x: c.x })) } as Layer;
    return base;
  };
  return parseDocument({ ...doc, name: `${doc.name} (ทำบล็อก กลับด้าน)`, background: '#FFFFFF', layers: doc.layers.map(flip) });
}
