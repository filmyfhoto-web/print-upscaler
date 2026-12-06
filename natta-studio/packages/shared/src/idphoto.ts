/**
 * รูปติดบัตร: ขนาดรูป, ขนาดกระดาษ, จัดหลายรูปต่อแผ่น และสร้างเอกสารพร้อมพิมพ์
 *
 * หมายเหตุ: ขนาด "นิ้ว" ของรูปติดบัตรแต่ละหน่วยงานไม่ตรงกัน ค่าด้านล่างเป็นค่าเริ่มต้นเท่านั้น
 * ผู้ใช้แก้ขนาดเองได้เสมอ (หน่วย มม.)
 */
import { createEmptyDocument, newId, parseDocument, type DesignDocument, type Layer } from './document';

export interface IdPhotoSize {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
}

export const ID_PHOTO_SIZES: IdPhotoSize[] = [
  { id: '1in', label: '1 นิ้ว', widthMm: 25, heightMm: 30 },
  { id: '1in-tall', label: '1 นิ้ว (ทรงยาว)', widthMm: 25, heightMm: 35 },
  { id: '1.5in', label: '1.5 นิ้ว', widthMm: 30, heightMm: 40 },
  { id: '2in', label: '2 นิ้ว', widthMm: 40, heightMm: 50 },
  { id: 'passport', label: 'พาสปอร์ต / วีซ่าทั่วไป', widthMm: 35, heightMm: 45 },
  { id: 'us-visa', label: 'วีซ่าอเมริกา 2×2 นิ้ว', widthMm: 51, heightMm: 51 },
];

export interface PaperSize {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
}

export const ID_PHOTO_PAPERS: PaperSize[] = [
  { id: '4x6', label: '4×6 นิ้ว (โฟโต้ 4R)', widthMm: 101.6, heightMm: 152.4 },
  { id: '5x7', label: '5×7 นิ้ว (5R)', widthMm: 127, heightMm: 177.8 },
  { id: 'a4', label: 'A4', widthMm: 210, heightMm: 297 },
  { id: 'a5', label: 'A5', widthMm: 148, heightMm: 210 },
];

export const ID_PHOTO_BACKGROUNDS: Array<{ id: string; label: string; color: string | null }> = [
  { id: 'original', label: 'ฉากเดิม', color: null },
  { id: 'white', label: 'ขาว', color: '#FFFFFF' },
  { id: 'blue', label: 'ฟ้า', color: '#3F7FC4' },
  { id: 'lightblue', label: 'ฟ้าอ่อน', color: '#BCD6F0' },
  { id: 'gray', label: 'เทา', color: '#D3D7DC' },
];

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** กรอบครอปใหญ่สุดตามสัดส่วน (กว้าง/สูง) วางกึ่งกลางภาพ */
export function defaultIdCrop(naturalWidth: number, naturalHeight: number, aspect: number): CropRect {
  let width = naturalWidth;
  let height = width / aspect;
  if (height > naturalHeight) {
    height = naturalHeight;
    width = height * aspect;
  }
  return { x: (naturalWidth - width) / 2, y: (naturalHeight - height) / 2, width, height };
}

/**
 * ปรับกรอบครอปให้อยู่ในภาพและคงสัดส่วน
 * scale = ขนาดเทียบกับกรอบใหญ่สุด (0.1–1) โดยยึดจุดกึ่งกลางเดิม
 */
export function fitIdCrop(naturalWidth: number, naturalHeight: number, aspect: number, centerX: number, centerY: number, scale: number): CropRect {
  const max = defaultIdCrop(naturalWidth, naturalHeight, aspect);
  const s = Math.min(1, Math.max(0.1, scale));
  const width = max.width * s;
  const height = max.height * s;
  const x = Math.min(naturalWidth - width, Math.max(0, centerX - width / 2));
  const y = Math.min(naturalHeight - height, Math.max(0, centerY - height / 2));
  return { x, y, width, height };
}

/** ความละเอียดจริงของรูป (DPI) เมื่อพิมพ์ที่ขนาด widthMm */
export function idPhotoDpi(cropWidthPx: number, widthMm: number): number {
  return Math.round(cropWidthPx / (widthMm / 25.4));
}

export interface SheetLayout {
  paperWidthMm: number;
  paperHeightMm: number;
  cols: number;
  rows: number;
  count: number;
  /** มุมซ้ายบนของแต่ละรูป (มม.) */
  cells: Array<{ x: number; y: number }>;
}

export interface SheetOptions {
  /** ขอบกระดาษ (มม.) */
  marginMm?: number;
  /** ระยะห่างระหว่างรูป (มม.) */
  gapMm?: number;
  /** จำนวนรูปสูงสุด (ไม่ใส่ = เต็มแผ่น) */
  maxCount?: number;
}

function fit(len: number, item: number, margin: number, gap: number) {
  return Math.max(0, Math.floor((len - 2 * margin + gap) / (item + gap) + 1e-9));
}

/** จัดรูปให้ได้มากที่สุดบนกระดาษ (ลองทั้งแนวตั้ง/แนวนอน) แล้ววางกลุ่มรูปกึ่งกลางแผ่น */
export function computeSheetLayout(photoW: number, photoH: number, paperW: number, paperH: number, opts: SheetOptions = {}): SheetLayout {
  const margin = opts.marginMm ?? 4;
  const gap = opts.gapMm ?? 2;
  const portrait = { pw: Math.min(paperW, paperH), ph: Math.max(paperW, paperH) };
  const options = [portrait, { pw: portrait.ph, ph: portrait.pw }].map(({ pw, ph }) => {
    const cols = fit(pw, photoW, margin, gap);
    const rows = fit(ph, photoH, margin, gap);
    return { pw, ph, cols, rows, total: cols * rows };
  });
  // ได้เท่ากันให้ใช้แนวตั้ง
  const best = options[1]!.total > options[0]!.total ? options[1]! : options[0]!;
  const count = Math.min(best.total, opts.maxCount && opts.maxCount > 0 ? Math.floor(opts.maxCount) : best.total);
  const cols = Math.min(best.cols, count);
  const rows = cols ? Math.ceil(count / cols) : 0;
  const blockW = cols * photoW + Math.max(0, cols - 1) * gap;
  const blockH = rows * photoH + Math.max(0, rows - 1) * gap;
  const ox = (best.pw - blockW) / 2;
  const oy = (best.ph - blockH) / 2;
  const cells: SheetLayout['cells'] = [];
  for (let i = 0; i < count; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    cells.push({ x: ox + c * (photoW + gap), y: oy + r * (photoH + gap) });
  }
  return { paperWidthMm: best.pw, paperHeightMm: best.ph, cols, rows, count, cells };
}

export type CutMarks = 'none' | 'ticks' | 'outline';

export interface IdPhotoSheetInput {
  name: string;
  /** "asset:<id>" ของรูป (ถ้าเปลี่ยนฉากหลัง ต้องเป็นภาพที่ตัดฉากหลังแล้ว) */
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  crop: CropRect;
  photoWidthMm: number;
  photoHeightMm: number;
  /** null = แผ่นละ 1 รูปพอดีขนาดรูป */
  paper: { widthMm: number; heightMm: number } | null;
  /** สีฉากหลังใหม่ (null = ใช้ฉากเดิมของภาพ) */
  background: string | null;
  dpi?: number;
  cutMarks?: CutMarks;
  sheet?: SheetOptions;
}

const CUT_COLOR = '#8A96A3';
const CUT_W = 0.15;
const TICK_LEN = 3;

function baseProps(name: string, x: number, y: number, width: number, height: number) {
  return { id: newId('L'), name, x, y, width, height, rotation: 0, opacity: 1, locked: false, visible: true, flipX: false, flipY: false, shadow: null };
}

function rect(name: string, x: number, y: number, w: number, h: number, fill: string | null, stroke: string | null = null, strokeWidth = 0): Layer {
  return { ...baseProps(name, x, y, w, h), role: name.startsWith('ฉากหลัง') ? 'background' : 'graphic', type: 'shape', shape: 'rect', fill, stroke, strokeWidth, strokeDash: null, cornerRadius: 0 } as Layer;
}

/** สร้างเอกสารแผ่นรูปติดบัตรพร้อมพิมพ์ (แต่ละรูปเป็นเลเยอร์ภาพที่ครอปจากไฟล์เดียวกัน แก้ต่อในเอดิเตอร์ได้) */
export function buildIdPhotoSheet(input: IdPhotoSheetInput): { doc: DesignDocument; layout: SheetLayout } {
  const { photoWidthMm: w, photoHeightMm: h } = input;
  const layout = input.paper
    ? computeSheetLayout(w, h, input.paper.widthMm, input.paper.heightMm, input.sheet)
    : { paperWidthMm: w, paperHeightMm: h, cols: 1, rows: 1, count: 1, cells: [{ x: 0, y: 0 }] };
  if (!layout.count) throw new Error('กระดาษเล็กเกินไปสำหรับรูปขนาดนี้');
  const doc = createEmptyDocument(input.name, layout.paperWidthMm, layout.paperHeightMm, input.dpi ?? 300, 0);
  doc.safeMm = 0;
  const layers: Layer[] = [];
  layout.cells.forEach((c, i) => {
    if (input.background) layers.push(rect(`ฉากหลัง ${i + 1}`, c.x, c.y, w, h, input.background));
    layers.push({
      ...baseProps(`รูป ${i + 1}`, c.x, c.y, w, h),
      role: 'photo',
      type: 'image',
      src: input.src,
      naturalWidth: input.naturalWidth,
      naturalHeight: input.naturalHeight,
      crop: { ...input.crop },
      preserveOriginal: true,
      cornerRadius: 0,
      mask: 'none',
    } as Layer);
  });

  const marks = input.paper ? (input.cutMarks ?? 'ticks') : 'none';
  if (marks === 'outline') {
    layout.cells.forEach((c, i) => layers.push(rect(`เส้นตัด ${i + 1}`, c.x, c.y, w, h, null, CUT_COLOR, CUT_W)));
  } else if (marks === 'ticks') {
    // ขีดบอกแนวตัดที่ขอบกระดาษ ตรงกับขอบรูปทุกคอลัมน์/แถว
    const xs = [...new Set(layout.cells.flatMap((c) => [c.x, c.x + w]).map((v) => +v.toFixed(3)))];
    const ys = [...new Set(layout.cells.flatMap((c) => [c.y, c.y + h]).map((v) => +v.toFixed(3)))];
    const top = Math.min(...ys);
    const bottom = Math.max(...ys);
    const left = Math.min(...xs);
    const right = Math.max(...xs);
    const len = (space: number) => Math.min(TICK_LEN, Math.max(0, space - 0.5));
    const lt = len(top);
    const lb = len(layout.paperHeightMm - bottom);
    const ll = len(left);
    const lr = len(layout.paperWidthMm - right);
    for (const x of xs) {
      if (lt > 0) layers.push(rect('เส้นตัด', x - CUT_W / 2, top - 0.5 - lt, CUT_W, lt, CUT_COLOR));
      if (lb > 0) layers.push(rect('เส้นตัด', x - CUT_W / 2, bottom + 0.5, CUT_W, lb, CUT_COLOR));
    }
    for (const y of ys) {
      if (ll > 0) layers.push(rect('เส้นตัด', left - 0.5 - ll, y - CUT_W / 2, ll, CUT_W, CUT_COLOR));
      if (lr > 0) layers.push(rect('เส้นตัด', right + 0.5, y - CUT_W / 2, lr, CUT_W, CUT_COLOR));
    }
  }
  doc.layers = layers;
  return { doc: parseDocument(doc), layout };
}

/**
 * จัดกรอบครอปอัตโนมัติจาก alpha mask ของคน (จากโมเดลตัดฉาก)
 * - หาแนวยอดศีรษะ และกึ่งกลางศีรษะ
 * - ประมาณความกว้างศีรษะที่ระดับตา (จุดแรกที่ระยะจากยอดศีรษะ ≥ 0.6 × ความกว้าง)
 * - ความสูงศีรษะ (ยอดศีรษะ–คาง) ≈ 1.35 × ความกว้าง ให้กินพื้นที่ headRatio ของความสูงรูป และเว้นด้านบน topRatio
 * เป็นการประมาณจากรูปร่าง ไม่ใช่การตรวจจับใบหน้า — ผู้ใช้ปรับต่อได้เสมอ
 * คืน null ถ้าหาคนในภาพไม่เจอ
 */
export function autoIdCrop(
  mask: ArrayLike<number>,
  maskWidth: number,
  maskHeight: number,
  naturalWidth: number,
  naturalHeight: number,
  aspect: number,
  opts: { headRatio?: number; topRatio?: number } = {},
): CropRect | null {
  const headRatio = opts.headRatio ?? 0.7;
  const topRatio = opts.topRatio ?? 0.1;
  const minRun = Math.max(2, Math.round(maskWidth * 0.01));
  const rowInfo = (y: number) => {
    let n = 0;
    let sx = 0;
    let left = -1;
    let right = -1;
    for (let x = 0; x < maskWidth; x++) {
      if (mask[y * maskWidth + x]! >= 128) {
        n++;
        sx += x;
        if (left < 0) left = x;
        right = x;
      }
    }
    return { n, cx: n ? sx / n : 0, width: n ? right - left + 1 : 0 };
  };
  let crown = -1;
  for (let y = 0; y < maskHeight; y++) {
    if (rowInfo(y).n >= minRun) {
      crown = y;
      break;
    }
  }
  if (crown < 0) return null;
  let headW = 0;
  let cxSum = 0;
  let cxN = 0;
  for (let y = crown; y < maskHeight; y++) {
    const r = rowInfo(y);
    if (r.n) {
      cxSum += r.cx;
      cxN++;
    }
    if (y - crown >= 0.6 * r.width && r.width > 0) {
      headW = r.width;
      break;
    }
  }
  if (!headW || !cxN) return null;
  const sx = naturalWidth / maskWidth;
  const sy = naturalHeight / maskHeight;
  const headH = 1.35 * headW * sx; // ความสูงศีรษะเป็นพิกเซลภาพจริง (ประมาณจากความกว้าง)
  const cropH = headH / headRatio;
  const max = defaultIdCrop(naturalWidth, naturalHeight, aspect);
  const scale = cropH / max.height;
  const centerX = (cxSum / cxN) * sx;
  const top = crown * sy - topRatio * Math.min(cropH, max.height);
  return fitIdCrop(naturalWidth, naturalHeight, aspect, centerX, top + Math.min(cropH, max.height) / 2, scale);
}
