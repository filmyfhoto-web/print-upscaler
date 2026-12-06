/** การขยายภาพ: คำนวณอัตราขยายให้ได้ DPI ที่ต้องการ และขอบเขตความแรงของ AI */
import { createEmptyDocument, newId, parseDocument, type DesignDocument, type Layer } from './document';

/** โมเดล AI ขยายได้สูงสุด ×4 ต่อครั้ง */
export const AI_UPSCALE_MAX_SCALE = 4;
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
