/**
 * ป้ายเมนู / ราคา — จัดหน้าอัตโนมัติจากรายการที่พิมพ์ (บรรทัดละ 1 รายการ)
 * ทุกชื่อ/ราคาเป็นเลเยอร์ข้อความจริง เก็บตามที่พิมพ์ทุกตัวอักษร (ไม่แก้คำ ไม่เติมคำ) และใส่ใน requiredTexts ให้ Preflight ตรวจ
 */
import { createEmptyDocument, newId, type DesignDocument, type Layer, type ShapeLayer, type TextLayer } from './document';
import { MM_PER_PT } from './units';

export type MenuEntry = { kind: 'heading'; text: string } | { kind: 'item'; name: string; price: string };

/** ราคาท้ายบรรทัด เช่น 50 · 1,200 · 45.50 · ฿60 · 60 บาท · 60.- */
const PRICE_RE = /^(.*?\S)(?:\s*[|\t]\s*|\s*[.…·_]{2,}\s*|\s+)(฿\s?\d[\d,]*(?:\.\d+)?(?:\s*(?:บาท|\.-|-))?|\d[\d,]*(?:\.\d+)?(?:\s*(?:บาท|฿|\.-|-))?(?:\s*\/\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:บาท|฿|\.-|-))?)*)$/;

/**
 * แปลงข้อความเป็นรายการเมนู
 * - "# ชื่อหมวด" หรือ "ชื่อหมวด:" = หัวข้อหมวด
 * - "ชื่อเมนู 50" / "ชื่อเมนู | 50" / "ชื่อเมนู ..... 50 บาท" / "ชื่อเมนู 40/50" = รายการ + ราคา
 * - บรรทัดที่ไม่มีราคา = รายการไม่มีราคา (แจ้งเตือน)
 */
export function parseMenuText(text: string): { entries: MenuEntry[]; warnings: string[] } {
  const entries: MenuEntry[] = [];
  const warnings: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      const h = line.replace(/^#+\s*/, '').trim();
      if (h) entries.push({ kind: 'heading', text: h });
      continue;
    }
    if (/[:：]$/.test(line) && !PRICE_RE.test(line)) {
      entries.push({ kind: 'heading', text: line.replace(/[:：]$/, '').trim() });
      continue;
    }
    const m = PRICE_RE.exec(line);
    if (m) entries.push({ kind: 'item', name: m[1]!.trim(), price: m[2]!.trim() });
    else {
      entries.push({ kind: 'item', name: line, price: '' });
      warnings.push(`ไม่พบราคา: "${line.slice(0, 30)}"`);
    }
  }
  return { entries, warnings };
}

export interface MenuTheme {
  id: string;
  label: string;
  background: string;
  text: string;
  price: string;
  accent: string;
}

export const MENU_THEMES: MenuTheme[] = [
  { id: 'cafe', label: 'คาเฟ่ครีม', background: '#FAF6EE', text: '#3B2A1E', price: '#B5651D', accent: '#7A4E2D' },
  { id: 'navy', label: 'กรมท่า-ทอง', background: '#102A43', text: '#FFFFFF', price: '#FFD43B', accent: '#9FC6EC' },
  { id: 'green', label: 'เขียวเข้ม', background: '#1F3B2D', text: '#F8F1D5', price: '#F2C94C', accent: '#A9D18E' },
  { id: 'white-red', label: 'ขาว-แดง', background: '#FFFFFF', text: '#102A43', price: '#C92A2A', accent: '#C92A2A' },
  { id: 'black', label: 'ดำ-ส้ม', background: '#1A1A1A', text: '#FFFFFF', price: '#FF922B', accent: '#FF922B' },
];

export interface MenuLayoutInput {
  widthMm: number;
  heightMm: number;
  safeMm: number;
  title: string;
  footer: string;
  entries: MenuEntry[];
  columns: 1 | 2 | 3;
  fontFamily: string;
  theme: MenuTheme;
  /** เส้นประคั่นใต้แต่ละรายการ */
  separators: boolean;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const mmToPt = (mm: number) => r2(mm / MM_PER_PT);
/** ความกว้างเฉลี่ยของตัวอักษรไทย/อังกฤษ ≈ 0.55 em (ประมาณการแบบเผื่อไว้) */
const CHAR_EM = 0.56;
const LINE = 1.25;

function text(name: string, t: string, x: number, y: number, w: number, fontMm: number, o: Partial<TextLayer>): TextLayer {
  return {
    id: newId('menu'),
    name,
    role: 'text',
    type: 'text',
    text: t,
    x: r2(x),
    y: r2(y),
    width: r2(Math.max(1, w)),
    height: r2(fontMm * LINE),
    rotation: 0,
    opacity: 1,
    locked: false,
    visible: true,
    flipX: false,
    flipY: false,
    shadow: null,
    fontFamily: 'Sarabun',
    fontSize: mmToPt(fontMm),
    fontWeight: 400,
    fontStyle: 'normal',
    fill: '#102A43',
    textAlign: 'left',
    lineHeight: LINE,
    charSpacing: 0,
    underline: false,
    strokes: [],
    curve: 0,
    ...o,
  };
}

/**
 * แบ่งรายการลงคอลัมน์ (หัวข้อหมวดนับ 1.3 แถว): เลือกจุดแบ่งที่ทำให้คอลัมน์ที่ยาวที่สุดสั้นที่สุด
 * ไม่ทิ้งหัวข้อไว้ท้ายคอลัมน์ และถ้ายาวใกล้เคียงกัน เลือกแบ่งตรงหัวข้อหมวด (ไม่ตัดหมวดกลางคัน)
 */
export function splitColumns(entries: MenuEntry[], columns: number): MenuEntry[][] {
  const n = entries.length;
  const cols = Math.max(1, Math.min(columns, n));
  if (cols <= 1) return [entries.slice()];
  const w = entries.map((e) => (e.kind === 'heading' ? 1.3 : 1));
  const pre = [0];
  for (const x of w) pre.push(pre[pre.length - 1]! + x);
  const hasHeadings = entries.some((e) => e.kind === 'heading');
  let best = { score: Infinity, cuts: [] as number[] };
  const walk = (from: number, left: number, cuts: number[]) => {
    if (left === 1) {
      const all = [...cuts, n];
      let prev = 0;
      let max = 0;
      let penalty = 0;
      for (const c of all) {
        if (entries[c - 1]!.kind === 'heading') return; // หัวข้อค้างท้ายคอลัมน์
        max = Math.max(max, pre[c]! - pre[prev]!);
        if (c < n && hasHeadings && entries[c]!.kind !== 'heading') penalty += 0.35;
        prev = c;
      }
      const score = max + penalty;
      if (score <= best.score + 1e-9) best = { score, cuts }; // เท่ากัน → ให้คอลัมน์ซ้ายยาวกว่า
      return;
    }
    for (let c = from + 1; c <= n - (left - 1); c++) walk(c, left - 1, [...cuts, c]);
  };
  walk(0, cols, []);
  if (!best.cuts.length) {
    // ทุกการแบ่งทำให้มีหัวข้อค้าง (เช่น มีแต่หัวข้อ) → แบ่งเท่า ๆ กัน
    const per = Math.ceil(n / cols);
    best.cuts = Array.from({ length: cols - 1 }, (_, i) => Math.min(n, per * (i + 1)));
  }
  const out: MenuEntry[][] = [];
  let prev = 0;
  for (const c of [...best.cuts, n]) {
    out.push(entries.slice(prev, c));
    prev = c;
  }
  return out.filter((c) => c.length);
}

/** สร้างเลเยอร์ของป้ายเมนูในพื้นที่ปลอดภัย */
export function buildMenuLayers(input: MenuLayoutInput): { layers: Layer[]; requiredTexts: string[]; itemFontPt: number } {
  const { widthMm: W, heightMm: H, theme } = input;
  const safe = Math.max(0, Math.min(input.safeMm, W / 4, H / 4));
  const x0 = safe;
  const innerW = W - safe * 2;
  let y = safe;
  let innerH = H - safe * 2;
  const layers: Layer[] = [];
  const required: string[] = [];
  const font = input.fontFamily;

  const title = input.title.trim();
  if (title) {
    const boxH = innerH * 0.16;
    const fMm = Math.min(boxH * 0.62, innerW / Math.max(1, title.length * CHAR_EM * 1.05));
    layers.push(text('หัวป้าย', title, x0, y + (boxH - fMm * LINE) / 2, innerW, fMm, { fontFamily: font, fontWeight: 700, fill: theme.accent, textAlign: 'center' }));
    required.push(title);
    y += boxH;
    innerH -= boxH;
  }
  const footer = input.footer.trim();
  let footerY = 0;
  let footerMm = 0;
  if (footer) {
    const boxH = innerH * 0.08;
    footerMm = Math.min(boxH * 0.55, innerW / Math.max(1, footer.length * CHAR_EM));
    innerH -= boxH;
    footerY = y + innerH + (boxH - footerMm * LINE) / 2;
  }

  const entries = input.entries.filter((e) => (e.kind === 'heading' ? e.text.trim() : e.name.trim()));
  const cols = Math.max(1, Math.min(3, input.columns));
  const split = splitColumns(entries, cols);
  const gap = cols > 1 ? innerW * 0.05 : 0;
  const colW = (innerW - gap * (cols - 1)) / cols;
  const rowsMax = Math.max(...split.map((c) => c.reduce((s, e) => s + (e.kind === 'heading' ? 1.3 : 1), 0)), 1);
  // แถวน้อยไม่ให้ตัวโตเกินไป (อย่างน้อยคิดเหมือนมี 6 แถว)
  const rowH = innerH / Math.max(rowsMax, 6);
  const hasPrice = entries.some((e) => e.kind === 'item' && e.price);
  const priceW = hasPrice ? colW * 0.28 : 0;
  const nameW = colW - priceW - (hasPrice ? colW * 0.03 : 0);
  const longestName = Math.max(1, ...entries.map((e) => (e.kind === 'item' ? e.name.length : 0)));
  const longestPrice = Math.max(1, ...entries.map((e) => (e.kind === 'item' ? e.price.length : 0)));
  const longestHeading = Math.max(1, ...entries.map((e) => (e.kind === 'heading' ? e.text.length : 0)));
  const fMm = Math.max(1, Math.min(rowH * 0.5, nameW / (longestName * CHAR_EM), hasPrice ? priceW / (longestPrice * CHAR_EM) : Infinity, colW / (longestHeading * CHAR_EM * 1.15)));

  split.forEach((col, ci) => {
    const cx = x0 + ci * (colW + gap);
    let ry = y;
    for (const e of col) {
      if (e.kind === 'heading') {
        const h = rowH * 1.3;
        const hf = fMm * 1.15;
        layers.push(text(`หมวด ${e.text}`, e.text, cx, ry + h - hf * LINE - rowH * 0.12, colW, hf, { fontFamily: font, fontWeight: 700, fill: theme.accent }));
        required.push(e.text);
        ry += h;
        continue;
      }
      const ty = ry + (rowH - fMm * LINE) / 2;
      layers.push(text(`เมนู ${e.name}`, e.name, cx, ty, nameW, fMm, { fontFamily: font, fontWeight: 500, fill: theme.text }));
      required.push(e.name);
      if (e.price) {
        layers.push(text(`ราคา ${e.name}`, e.price, cx + colW - priceW, ty, priceW, fMm, { fontFamily: font, fontWeight: 700, fill: theme.price, textAlign: 'right' }));
        required.push(e.price);
      }
      if (input.separators) {
        const sw = r2(Math.max(0.2, fMm * 0.05));
        const line: ShapeLayer = {
          id: newId('menu'),
          name: 'เส้นคั่น',
          role: 'graphic',
          type: 'shape',
          shape: 'line',
          x: r2(cx),
          y: r2(ry + rowH - sw),
          width: r2(colW),
          height: sw,
          rotation: 0,
          opacity: 0.45,
          locked: false,
          visible: true,
          flipX: false,
          flipY: false,
          shadow: null,
          fill: null,
          stroke: theme.text,
          strokeWidth: sw,
          strokeDash: [sw, sw * 2],
          cornerRadius: 0,
        };
        layers.push(line);
      }
      ry += rowH;
    }
  });

  if (footer) {
    layers.push(text('ข้อความท้าย', footer, x0, footerY, innerW, footerMm, { fontFamily: font, fontWeight: 400, fill: theme.text, textAlign: 'center' }));
    required.push(footer);
  }
  return { layers, requiredTexts: [...new Set(required)], itemFontPt: mmToPt(fMm) };
}

/** สร้างงานใหม่สำหรับป้ายเมนู */
export function buildMenuDocument(input: MenuLayoutInput & { name: string; dpi: number; bleedMm: number }): DesignDocument {
  const doc = createEmptyDocument(input.name, input.widthMm, input.heightMm, input.dpi, input.bleedMm, input.safeMm);
  const { layers, requiredTexts } = buildMenuLayers(input);
  doc.background = input.theme.background;
  doc.layers = layers;
  doc.requiredTexts = requiredTexts;
  return doc;
}
