/**
 * จัดหน้าพิมพ์ (Imposition / N-up): วางงานชิ้นเดียวซ้ำหลายชิ้นบนกระดาษแผ่นใหญ่ พร้อมระยะตัดตกและเส้นตัด
 *
 * หลักการ:
 * - งานแต่ละชิ้นเป็น "ภาพของงานที่รวมระยะตัดตกแล้ว" (เรนเดอร์จากงานที่เปิดอยู่ หรือไฟล์ภาพ)
 * - ระยะห่างระหว่างชิ้นน้อยกว่า 2 เท่าของระยะตัดตก → ตัดระยะตัดตกด้านในให้เหลือครึ่งหนึ่งของระยะห่าง (ไม่ทับกัน)
 *   ระยะห่าง 0 = ตัดชนกัน (ใช้เส้นตัดร่วม)
 * - เส้นตัด: ขีดที่ขอบนอกของกลุ่มงาน ตรงแนวขอบงานทุกคอลัมน์/แถว (ตัดด้วยเครื่องตัดกระดาษได้ทั้งแผ่น)
 */
import { createEmptyDocument, newId, parseDocument, type DesignDocument, type Layer } from './document';
import { cutLayerFromPath, mapCutPath, rotateCutPath90, type CutPath } from './cutcontour';

export interface ImpositionSheet {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
}

/** กระดาษที่ใช้บ่อยในร้าน (แนวตั้ง — ระบบลองแนวนอนให้เองด้วย) */
export const IMPOSITION_SHEETS: ImpositionSheet[] = [
  { id: 'a4', label: 'A4 (21×29.7 ซม.)', widthMm: 210, heightMm: 297 },
  { id: 'a3', label: 'A3 (29.7×42 ซม.)', widthMm: 297, heightMm: 420 },
  { id: 'sra3', label: 'SRA3 (32×45 ซม.)', widthMm: 320, heightMm: 450 },
  { id: '13x19', label: '13×19 นิ้ว (33×48.3 ซม.)', widthMm: 330, heightMm: 483 },
  { id: 'a5', label: 'A5 (14.8×21 ซม.)', widthMm: 148, heightMm: 210 },
  { id: '4x6', label: '4×6 นิ้ว (10.2×15.2 ซม.)', widthMm: 102, heightMm: 152 },
];

export type ImpositionRotate = 'auto' | 'none' | 'rotate';
export type ImpositionMarks = 'none' | 'ticks' | 'outline';

export interface ImpositionOptions {
  /** ขนาดชิ้นงานหลังตัด (มม.) */
  itemWidthMm: number;
  itemHeightMm: number;
  /** ระยะตัดตกของชิ้นงาน (มม.) — ภาพชิ้นงานต้องมีระยะนี้ครบทุกด้าน */
  bleedMm: number;
  sheetWidthMm: number;
  sheetHeightMm: number;
  /** ขอบกระดาษที่เครื่องพิมพ์ไม่พิมพ์ (มม.) — ระยะตัดตกด้านนอกต้องอยู่ในขอบนี้ */
  marginMm: number;
  /** ระยะห่างระหว่างชิ้น (มม.) 0 = ตัดชนกัน */
  gapMm: number;
  rotate: ImpositionRotate;
  /** ใช้แนวกระดาษตามที่กรอก (ไม่ลองหมุนกระดาษ) */
  lockSheetOrientation?: boolean;
  /** จำนวนชิ้นต่อแผ่นสูงสุด (ไม่ใส่ = เต็มแผ่น) */
  maxCount?: number;
}

export interface ImpositionLayout {
  sheetWidthMm: number;
  sheetHeightMm: number;
  /** ชิ้นงานถูกหมุน 90° บนแผ่น */
  rotated: boolean;
  /** ขนาดชิ้นงานบนแผ่น (หลังหมุนแล้ว) */
  itemWidthMm: number;
  itemHeightMm: number;
  cols: number;
  rows: number;
  count: number;
  /** มุมซ้ายบนของขนาดตัดของแต่ละชิ้น (มม.) */
  cells: Array<{ x: number; y: number }>;
  /** ระยะตัดตกด้านใน (ระหว่างชิ้น) ที่ใช้ได้จริง */
  innerBleedMm: number;
  /** พื้นที่กระดาษที่เป็นชิ้นงาน (%) */
  usedPercent: number;
}

const EPS = 1e-9;
/** จำนวนชิ้นที่วางได้ในความยาว len: n*item + (n-1)*gap + 2*bleed ≤ len - 2*margin */
function fitCount(len: number, item: number, margin: number, gap: number, bleed: number) {
  const avail = len - 2 * margin - 2 * bleed;
  if (avail + EPS < item) return 0;
  return Math.max(0, Math.floor((avail + gap) / (item + gap) + EPS));
}

/** หาการจัดที่ได้จำนวนชิ้นมากที่สุด (ลองหมุนกระดาษ/หมุนชิ้นงาน) แล้ววางกลุ่มชิ้นงานกึ่งกลางแผ่น */
export function computeImposition(o: ImpositionOptions): ImpositionLayout {
  const { bleedMm: b, marginMm: m, gapMm: g } = o;
  if (!(o.itemWidthMm > 0 && o.itemHeightMm > 0 && o.sheetWidthMm > 0 && o.sheetHeightMm > 0)) throw new Error('ขนาดงาน/กระดาษไม่ถูกต้อง');
  if (b < 0 || m < 0 || g < 0) throw new Error('ระยะต้องไม่ติดลบ');
  const sheets = o.lockSheetOrientation
    ? [{ w: o.sheetWidthMm, h: o.sheetHeightMm }]
    : [
        { w: Math.min(o.sheetWidthMm, o.sheetHeightMm), h: Math.max(o.sheetWidthMm, o.sheetHeightMm) },
        { w: Math.max(o.sheetWidthMm, o.sheetHeightMm), h: Math.min(o.sheetWidthMm, o.sheetHeightMm) },
      ];
  const rots = o.rotate === 'auto' ? [false, true] : [o.rotate === 'rotate'];
  type Cand = { w: number; h: number; rot: boolean; iw: number; ih: number; cols: number; rows: number; total: number };
  let best: Cand | null = null;
  for (const rot of rots)
    for (const s of sheets) {
      const iw = rot ? o.itemHeightMm : o.itemWidthMm;
      const ih = rot ? o.itemWidthMm : o.itemHeightMm;
      const cols = fitCount(s.w, iw, m, g, b);
      const rows = fitCount(s.h, ih, m, g, b);
      const c: Cand = { ...s, rot, iw, ih, cols, rows, total: cols * rows };
      // มากกว่าเท่านั้นจึงเปลี่ยน → เท่ากันใช้แบบไม่หมุนงาน/กระดาษแนวตั้งก่อน
      if (!best || c.total > best.total) best = c;
    }
  const c = best!;
  const count = Math.min(c.total, o.maxCount && o.maxCount > 0 ? Math.floor(o.maxCount) : c.total);
  const cols = Math.min(c.cols, count);
  const rows = cols ? Math.ceil(count / cols) : 0;
  const blockW = cols * c.iw + Math.max(0, cols - 1) * g;
  const blockH = rows * c.ih + Math.max(0, rows - 1) * g;
  const ox = (c.w - blockW) / 2;
  const oy = (c.h - blockH) / 2;
  const cells: ImpositionLayout['cells'] = [];
  for (let i = 0; i < count; i++) cells.push({ x: ox + (i % cols) * (c.iw + g), y: oy + Math.floor(i / cols) * (c.ih + g) });
  return {
    sheetWidthMm: c.w,
    sheetHeightMm: c.h,
    rotated: c.rot,
    itemWidthMm: c.iw,
    itemHeightMm: c.ih,
    cols,
    rows,
    count,
    cells,
    innerBleedMm: Math.min(b, g / 2),
    usedPercent: Math.round(((count * c.iw * c.ih) / (c.w * c.h)) * 1000) / 10,
  };
}

/** จำนวนแผ่นที่ต้องพิมพ์ให้ได้ตามจำนวนชิ้น */
export function sheetsNeeded(quantity: number, perSheet: number): number {
  if (perSheet <= 0) return 0;
  return Math.ceil(Math.max(0, quantity) / perSheet);
}

export interface ImpositionSheetInput {
  name: string;
  layout: ImpositionLayout;
  /** ระยะตัดตกที่ภาพชิ้นงานมี (มม.) */
  bleedMm: number;
  /** "asset:<id>" ของภาพชิ้นงาน (รวมระยะตัดตก) — ถ้า layout.rotated ต้องเป็นภาพที่หมุน 90° แล้ว */
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  marks: ImpositionMarks;
  dpi?: number;
  /** เส้นไดคัทของชิ้นงาน (มม. จากมุมซ้ายบนของชิ้นงานจริง ทิศเดิมก่อนหมุน) — วางให้ทุกชิ้นบนแผ่น */
  cutPaths?: CutPath[];
}

const MARK_COLOR = '#000000';
const MARK_W = 0.15;
const MARK_LEN = 4;
/** ระยะเว้นระหว่างขอบระยะตัดตกกับเส้นตัด (มม.) */
const MARK_OFFSET = 1;

function base(name: string, x: number, y: number, width: number, height: number) {
  return { id: newId('L'), name, x, y, width, height, rotation: 0, opacity: 1, locked: false, visible: true, flipX: false, flipY: false, shadow: null };
}
function rect(name: string, x: number, y: number, w: number, h: number, fill: string | null, stroke: string | null = null, strokeWidth = 0): Layer {
  return { ...base(name, x, y, w, h), role: 'graphic', type: 'shape', shape: 'rect', fill, stroke, strokeWidth, strokeDash: null, cornerRadius: 0 } as Layer;
}

/** สร้างเอกสารแผ่นพิมพ์: ภาพชิ้นงานหลายชิ้น (ครอประยะตัดตกด้านในให้ไม่ทับกัน) + เส้นตัด — ส่งออก PDF/TIFF/CMYK ต่อได้ตามปกติ */
export function buildImpositionSheet(input: ImpositionSheetInput): DesignDocument {
  const L = input.layout;
  if (!L.count) throw new Error('กระดาษเล็กเกินไปสำหรับงานขนาดนี้');
  const b = Math.max(0, input.bleedMm);
  const ib = Math.min(b, L.innerBleedMm);
  const doc = createEmptyDocument(input.name, L.sheetWidthMm, L.sheetHeightMm, input.dpi ?? 300, 0);
  doc.safeMm = 0;
  // พิกเซลต่อ มม. ของภาพชิ้นงาน
  const fullW = L.itemWidthMm + 2 * b;
  const fullH = L.itemHeightMm + 2 * b;
  const kx = input.naturalWidth / fullW;
  const ky = input.naturalHeight / fullH;
  const layers: Layer[] = [];
  L.cells.forEach((c, i) => {
    const col = i % L.cols;
    const row = Math.floor(i / L.cols);
    const lastCol = col === L.cols - 1 || i === L.count - 1;
    const lastRow = row === L.rows - 1 || i + L.cols >= L.count;
    // ระยะตัดตกที่แสดงแต่ละด้าน: ด้านนอกเต็ม ด้านในเหลือครึ่งของระยะห่าง
    const bl = col === 0 ? b : ib;
    const br = lastCol ? b : ib;
    const bt = row === 0 ? b : ib;
    const bb = lastRow ? b : ib;
    layers.push({
      ...base(`ชิ้นที่ ${i + 1}`, c.x - bl, c.y - bt, L.itemWidthMm + bl + br, L.itemHeightMm + bt + bb),
      role: 'graphic',
      type: 'image',
      src: input.src,
      naturalWidth: input.naturalWidth,
      naturalHeight: input.naturalHeight,
      crop: { x: (b - bl) * kx, y: (b - bt) * ky, width: (L.itemWidthMm + bl + br) * kx, height: (L.itemHeightMm + bt + bb) * ky },
      preserveOriginal: false,
      cornerRadius: 0,
      mask: 'none',
    } as Layer);
  });

  if (input.marks === 'outline') {
    L.cells.forEach((c, i) => layers.push(rect(`เส้นตัด ${i + 1}`, c.x, c.y, L.itemWidthMm, L.itemHeightMm, null, MARK_COLOR, MARK_W)));
  } else if (input.marks === 'ticks') {
    const xs = [...new Set(L.cells.flatMap((c) => [c.x, c.x + L.itemWidthMm]).map((v) => +v.toFixed(3)))];
    const ys = [...new Set(L.cells.flatMap((c) => [c.y, c.y + L.itemHeightMm]).map((v) => +v.toFixed(3)))];
    // เส้นตัดเริ่มนอกระยะตัดตก และยาวได้ไม่เกินขอบกระดาษ
    const top = Math.min(...ys) - b - MARK_OFFSET;
    const bottom = Math.max(...ys) + b + MARK_OFFSET;
    const left = Math.min(...xs) - b - MARK_OFFSET;
    const right = Math.max(...xs) + b + MARK_OFFSET;
    const len = (space: number) => Math.min(MARK_LEN, Math.max(0, space - 0.5));
    const lt = len(top);
    const lb = len(L.sheetHeightMm - bottom);
    const ll = len(left);
    const lr = len(L.sheetWidthMm - right);
    for (const x of xs) {
      if (lt > 0) layers.push(rect('เส้นตัด', x - MARK_W / 2, top - lt, MARK_W, lt, MARK_COLOR));
      if (lb > 0) layers.push(rect('เส้นตัด', x - MARK_W / 2, bottom, MARK_W, lb, MARK_COLOR));
    }
    for (const y of ys) {
      if (ll > 0) layers.push(rect('เส้นตัด', left - ll, y - MARK_W / 2, ll, MARK_W, MARK_COLOR));
      if (lr > 0) layers.push(rect('เส้นตัด', right, y - MARK_W / 2, lr, MARK_W, MARK_COLOR));
    }
  }
  // เส้นไดคัทของทุกชิ้น (เวกเตอร์ ส่งออก PDF เป็นสี spot CutContour)
  if (input.cutPaths?.length) {
    const origH = L.rotated ? L.itemWidthMm : L.itemHeightMm;
    const item = L.rotated ? input.cutPaths.map((p) => rotateCutPath90(p, origH)) : input.cutPaths;
    L.cells.forEach((c, i) => {
      item.forEach((p, j) => {
        const moved = mapCutPath(p, (x, y) => [x + c.x, y + c.y]);
        const layer = cutLayerFromPath(moved, `ชิ้นที่ ${i + 1}${item.length > 1 ? `.${j + 1}` : ''}`, newId('L'));
        if (layer) layers.push(layer);
      });
    });
  }
  doc.layers = layers;
  return parseDocument(doc);
}
