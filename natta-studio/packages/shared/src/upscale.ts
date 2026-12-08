/** การขยายภาพ: คำนวณอัตราขยายให้ได้ DPI ที่ต้องการ และขอบเขตความแรงของ AI */
import { createEmptyDocument, newId, parseDocument, type DesignDocument, type Layer } from './document';

/** โมเดล AI ขยายได้สูงสุด ×4 ต่อครั้ง */
export const AI_UPSCALE_MAX_SCALE = 4;
/** งานป้าย: AI ขยาย ×4 แล้วขยายต่อแบบคำนวณ (Lanczos) ได้รวมสูงสุด ×16 — ต้องตรงกับ UPSCALE_MAX_TOTAL ใน engine */
export const AI_UPSCALE_MAX_TOTAL = 16;
/** ขนาดภาพหลังขยายสูงสุด (ล้านพิกเซล) ค่าเริ่มต้นของเซิร์ฟเวอร์ — ต้องตรงกับ maxUpscaleOutputMp() ใน engine */
export const AI_UPSCALE_MAX_OUTPUT_MP = 100;
/** ภาพที่ตั้ง "รักษาภาพบุคคลต้นฉบับ" จำกัดความแรง AI ไม่ให้รายละเอียดใบหน้าเปลี่ยน (ผสมกับ Lanczos อย่างน้อย 40%) */
export const AI_UPSCALE_PRESERVE_MAX_STRENGTH = 0.6;

/** อัตราขยายที่ทำให้ภาพมีความละเอียดถึง targetDpi (ปัดขึ้นทีละ 0.1, ไม่เกิน max) — คืน 1 ถ้าละเอียดพออยู่แล้ว */
export function scaleForTargetDpi(currentDpi: number, targetDpi: number, max = AI_UPSCALE_MAX_SCALE): number {
  if (!(currentDpi > 0) || !(targetDpi > 0) || currentDpi >= targetDpi) return 1;
  return Math.min(max, Math.ceil((targetDpi / currentDpi) * 10 - 1e-9) / 10);
}

export function maxUpscaleStrength(preserveOriginal: boolean): number {
  return preserveOriginal ? AI_UPSCALE_PRESERVE_MAX_STRENGTH : 1;
}

export function defaultUpscaleStrength(preserveOriginal: boolean): number {
  return preserveOriginal ? 0.5 : 0.8;
}

export function clampUpscaleStrength(strength: number, preserveOriginal: boolean): number {
  return Math.min(maxUpscaleStrength(preserveOriginal), Math.max(0, strength));
}

/** ขนาดภาพหลังขยาย */
export function upscaledSize(width: number, height: number, scale: number): { width: number; height: number } {
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

// ---------- ขยายภาพเพื่อพิมพ์ตามขนาดกระดาษ ----------

export interface PrintSize {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
}

/** ขนาดพิมพ์ภาพที่ใช้บ่อย (แนวตั้ง — ระบบหมุนให้ตรงกับแนวภาพเอง) */
export const PRINT_PHOTO_SIZES: PrintSize[] = [
  { id: '4x6', label: '4×6 นิ้ว (4R)', widthMm: 101.6, heightMm: 152.4 },
  { id: '5x7', label: '5×7 นิ้ว (5R)', widthMm: 127, heightMm: 177.8 },
  { id: '6x8', label: '6×8 นิ้ว (6R)', widthMm: 152.4, heightMm: 203.2 },
  { id: '8x10', label: '8×10 นิ้ว (8R)', widthMm: 203.2, heightMm: 254 },
  { id: 'a4', label: 'A4 (21×29.7 ซม.)', widthMm: 210, heightMm: 297 },
  { id: '10x12', label: '10×12 นิ้ว', widthMm: 254, heightMm: 304.8 },
  { id: 'a3', label: 'A3 (29.7×42 ซม.)', widthMm: 297, heightMm: 420 },
  { id: '12x18', label: '12×18 นิ้ว', widthMm: 304.8, heightMm: 457.2 },
  { id: '16x20', label: '16×20 นิ้ว', widthMm: 406.4, heightMm: 508 },
  { id: '20x30', label: '20×30 นิ้ว', widthMm: 508, heightMm: 762 },
];

/** ขนาดป้ายที่ใช้บ่อย (ระบบหมุนให้ตรงกับแนวภาพเอง) */
export const SIGN_SIZES: PrintSize[] = [
  { id: 'fb-60x90', label: 'ฟิวเจอร์บอร์ด 60×90 ซม.', widthMm: 600, heightMm: 900 },
  { id: 'rollup-80x200', label: 'โรลอัพ 80×200 ซม.', widthMm: 800, heightMm: 2000 },
  { id: 'vinyl-1x2', label: 'ไวนิล 1×2 ม.', widthMm: 1000, heightMm: 2000 },
  { id: 'vinyl-1.2x2.4', label: 'ไวนิล 1.2×2.4 ม.', widthMm: 1200, heightMm: 2400 },
  { id: 'vinyl-1x3', label: 'ไวนิล 1×3 ม.', widthMm: 1000, heightMm: 3000 },
  { id: 'vinyl-2x4', label: 'ไวนิล 2×4 ม.', widthMm: 2000, heightMm: 4000 },
  { id: 'vinyl-3x6', label: 'ไวนิล 3×6 ม.', widthMm: 3000, heightMm: 6000 },
];

export interface SignDpiPreset {
  dpi: number;
  /** งานที่เหมาะ (ตาคนแยกรายละเอียดได้น้อยลงเมื่อดูไกลขึ้น) */
  use: string;
}

/** ความละเอียดงานป้ายตามประเภทงาน/ระยะดู — แนวทางเดียวกับระบบ print-upscaler เดิมของร้าน (ไม่ใช่ข้อกำหนดตายตัว) */
export const SIGN_DPI_PRESETS: SignDpiPreset[] = [
  { dpi: 72, use: 'ป้ายใหญ่ ดูไกลเกิน 5 ม.' },
  { dpi: 100, use: 'ไวนิล ป้ายหน้าร้าน' },
  { dpi: 150, use: 'โปสเตอร์ สติกเกอร์ โรลอัพ' },
  { dpi: 300, use: 'เมนู ใบปลิว งานดูใกล้' },
];

export type SignUnit = 'cm' | 'mm' | 'in' | 'm';
export const SIGN_UNITS: { id: SignUnit; label: string; mm: number }[] = [
  { id: 'cm', label: 'ซม.', mm: 10 },
  { id: 'mm', label: 'มม.', mm: 1 },
  { id: 'in', label: 'นิ้ว', mm: 25.4 },
  { id: 'm', label: 'เมตร', mm: 1000 },
];

export function unitToMm(v: number, unit: SignUnit): number {
  return v * (SIGN_UNITS.find((u) => u.id === unit)?.mm ?? 10);
}

/**
 * ขนาดป้ายที่ผู้ใช้กรอก → มม. (ล็อกสัดส่วน: กรอกด้านเดียวพอ อีกด้านคำนวณตามภาพ)
 * คืน null ถ้าไม่ได้กรอก (ให้ผู้เรียกใช้ค่าเริ่มต้น เช่น ขยาย ×4)
 */
export function signSizeMm(input: { width: number; height: number; unit: SignUnit; lock: boolean }, imgW: number, imgH: number): { widthMm: number; heightMm: number } | null {
  const w = input.width > 0 ? unitToMm(input.width, input.unit) : 0;
  const h = input.height > 0 ? unitToMm(input.height, input.unit) : 0;
  const r = imgW > 0 && imgH > 0 ? imgW / imgH : 1;
  if (input.lock) {
    if (w > 0) return { widthMm: w, heightMm: w / r };
    if (h > 0) return { widthMm: h * r, heightMm: h };
    return null;
  }
  if (w > 0 && h > 0) return { widthMm: w, heightMm: h };
  if (w > 0) return { widthMm: w, heightMm: w / r };
  if (h > 0) return { widthMm: h * r, heightMm: h };
  return null;
}

/** ขนาดภาพหลังขยายเกินเพดานของเซิร์ฟเวอร์หรือไม่ */
export function exceedsUpscaleOutput(width: number, height: number, scale: number, maxMp = AI_UPSCALE_MAX_OUTPUT_MP): boolean {
  const s = upscaledSize(width, height, scale);
  return s.width * s.height > maxMp * 1e6;
}

/** cover = เต็มกระดาษ (ครอปส่วนเกิน) · contain = เห็นภาพครบ (มีขอบขาว) */
export type PrintFit = 'cover' | 'contain';

export interface PrintUpscalePlan {
  /** ขนาดกระดาษหลังหมุนให้ตรงแนวภาพ */
  paperWidthMm: number;
  paperHeightMm: number;
  /** อัตราขยายที่ต้องใช้เพื่อให้ได้ dpi ที่ต้องการ (อาจเกิน 4) */
  scaleNeeded: number;
  /** อัตราขยายที่ใช้จริง (1–4) */
  scale: number;
  /** ความละเอียดบนกระดาษ ก่อน/หลังขยาย */
  dpiBefore: number;
  dpiAfter: number;
}

export function planPrintUpscale(imgW: number, imgH: number, paper: { widthMm: number; heightMm: number }, dpi: number, fit: PrintFit, maxScale = AI_UPSCALE_MAX_SCALE): PrintUpscalePlan {
  const landscape = imgW > imgH;
  const short = Math.min(paper.widthMm, paper.heightMm);
  const long = Math.max(paper.widthMm, paper.heightMm);
  const paperWidthMm = landscape ? long : short;
  const paperHeightMm = landscape ? short : long;
  // พิกเซลต่อมม. ของภาพบนกระดาษ: cover ใช้ด้านที่ต้องขยายมากกว่า, contain ใช้ด้านที่ขยายน้อยกว่า
  const pxPerMm = fit === 'cover' ? Math.min(imgW / paperWidthMm, imgH / paperHeightMm) : Math.max(imgW / paperWidthMm, imgH / paperHeightMm);
  const dpiBefore = pxPerMm * 25.4;
  const scaleNeeded = dpiBefore > 0 ? dpi / dpiBefore : 1;
  const scale = scaleForTargetDpi(dpiBefore, dpi, maxScale);
  return { paperWidthMm, paperHeightMm, scaleNeeded, scale, dpiBefore, dpiAfter: dpiBefore * scale };
}

export interface UpscaledPrintInput {
  name: string;
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  paperWidthMm: number;
  paperHeightMm: number;
  dpi: number;
  fit: PrintFit;
  preserveOriginal: boolean;
}

/** สร้างงานพิมพ์ภาพเดียวเต็มกระดาษ (cover = ครอปกึ่งกลางให้เต็ม, contain = วางกลางมีขอบขาว) */
export function buildUpscaledPrintDocument(input: UpscaledPrintInput): DesignDocument {
  const { paperWidthMm: PW, paperHeightMm: PH, naturalWidth: W, naturalHeight: H } = input;
  const doc = createEmptyDocument(input.name, PW, PH, input.dpi, 0);
  doc.safeMm = 0;
  const paperAspect = PW / PH;
  let crop: { x: number; y: number; width: number; height: number } | null = null;
  let x = 0;
  let y = 0;
  let w = PW;
  let h = PH;
  if (input.fit === 'cover') {
    if (W / H > paperAspect) {
      const cw = Math.round(H * paperAspect);
      crop = { x: Math.round((W - cw) / 2), y: 0, width: cw, height: H };
    } else {
      const ch = Math.round(W / paperAspect);
      crop = { x: 0, y: Math.round((H - ch) / 2), width: W, height: ch };
    }
  } else {
    const k = Math.min(PW / W, PH / H);
    w = W * k;
    h = H * k;
    x = (PW - w) / 2;
    y = (PH - h) / 2;
  }
  const layer = {
    id: newId('img'),
    name: input.name,
    role: 'photo',
    type: 'image',
    src: input.src,
    naturalWidth: W,
    naturalHeight: H,
    crop,
    x,
    y,
    width: w,
    height: h,
    rotation: 0,
    opacity: 1,
    locked: false,
    visible: true,
    flipX: false,
    flipY: false,
    shadow: null,
    preserveOriginal: input.preserveOriginal,
    cornerRadius: 0,
    mask: 'none',
  } as Layer;
  doc.layers = [layer];
  return parseDocument(doc);
}

/**
 * ตัวเลือกเก็บรายละเอียดตอนขยายด้วย AI (ทำในเครื่องทั้งหมด ไม่ส่งภาพออกไป)
 * - colour: คงสีเดิม — ปรับสีของผล AI ให้ตรงภาพต้นฉบับทีละบริเวณ (AI มักทำสีกรมท่าเป็นดำ สีเหลืองหม่น)
 * - graphic: ป้าย/ตัวหนังสือ/การ์ตูน — หาชุดสีพื้นเรียบของภาพเดิม แล้วทำขอบระหว่างสีให้คม สีพื้นตรงสีเดิม (ไม่ใช้กับภาพถ่าย)
 * - jpeg: ล้างรอยแตก — ลดสีเลอะเป็นบล็อกของภาพที่ส่งผ่าน LINE/Facebook (ทำก่อนขยาย)
 * - descreen: ล้างเม็ดสกรีน — ลดลายจุดของภาพที่สแกนจากงานพิมพ์ (ทำก่อนขยาย)
 * - deblur: เพิ่มความคม — ช่วยภาพเบลอเล็กน้อย (ไม่ใช่การกู้ภาพสั่นมาก)
 * - print: สีพิมพ์สด — เพิ่มความอิ่มสี/คอนทราสต์เล็กน้อยชดเชยสีหม่นเวลาพิมพ์ (ยังเป็น RGB ไม่ใช่การแปลง CMYK)
 */
export interface UpscaleTune {
  colour?: boolean;
  graphic?: boolean;
  jpeg?: boolean;
  descreen?: boolean;
  deblur?: boolean;
  print?: boolean;
}

export const UPSCALE_TUNE_OPTIONS: { id: keyof UpscaleTune; label: string; hint: string }[] = [
  { id: 'colour', label: 'คงสีเดิม', hint: 'ปรับสีผล AI ให้ตรงภาพต้นฉบับ — กันสีกรมท่ากลายเป็นดำ สีเหลือง/แดงหม่น (แนะนำเปิดไว้)' },
  { id: 'graphic', label: 'ป้าย / ตัวหนังสือ / การ์ตูน', hint: 'ขอบตัวหนังสือและลายเส้นคม สีพื้นเรียบตรงสีเดิม — ไม่เหมาะกับภาพถ่ายคน' },
  { id: 'jpeg', label: 'ล้างรอยแตก (รูปจาก LINE/FB)', hint: 'ลดสีเลอะเป็นบล็อกจากการบีบอัดไฟล์ ก่อนขยาย' },
  { id: 'descreen', label: 'ล้างเม็ดสกรีน (รูปสแกน)', hint: 'ลดลายจุดของภาพที่สแกนจากงานพิมพ์ ก่อนขยาย' },
  { id: 'deblur', label: 'เพิ่มความคม (ภาพเบลอเล็กน้อย)', hint: 'เพิ่มความคมหลังขยาย — ช่วยได้เฉพาะภาพเบลอเล็กน้อย ภาพสั่นมากกู้ไม่ได้' },
  { id: 'print', label: 'สีพิมพ์สด (ชดเชยสีหม่น)', hint: 'เพิ่มความอิ่มสี/คอนทราสต์เล็กน้อย เพราะงานพิมพ์จริงมักหม่นกว่าจอ — ไฟล์ยังเป็น RGB' },
];

/** ค่าเริ่มต้นตามประเภทงาน: ป้าย = คงสีเดิม + ขอบคมแบบกราฟิก, ภาพถ่าย = คงสีเดิม */
export function defaultUpscaleTune(kind: 'sign' | 'photo'): UpscaleTune {
  return kind === 'sign' ? { colour: true, graphic: true } : { colour: true };
}
