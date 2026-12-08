/**
 * ประมวลผลหลายภาพพร้อมกัน: กำหนดชุดคำสั่งครั้งเดียว ใช้กับทุกภาพ
 * ลำดับ: ปรับระดับแสงอัตโนมัติ → ลดนอยส์ → ขยาย/ปรับชัดด้วย AI → ตัดฉากหลัง (ทำหลังขยาย ขอบจะละเอียดกว่า)
 * ขั้นสุดท้าย (ย่อขนาด/เข้ารหัส PNG-JPG/ฝัง DPI) ทำที่ฝั่งแอป
 */
import type { ImageProcessOp } from './api';

export type BatchEnlarge = 'none' | 'sharpen' | 'x2' | 'x4';
export type BatchRemoveBg = 'none' | 'ai' | 'color';
export type BatchFormat = 'png' | 'jpg';

export interface BatchSettings {
  autoLevels: boolean;
  /** 0 = ไม่ลด, 1–3 = แรงขึ้น */
  denoise: 0 | 1 | 2 | 3;
  enlarge: BatchEnlarge;
  /** ความแรงของ AI 0–1 */
  aiStrength: number;
  /** ปรับผิวหน้าให้เนียน (ในเครื่อง ไม่ใช้ AI สร้างหน้าใหม่) */
  skinSmooth: boolean;
  removeBg: BatchRemoveBg;
  /** ย่อให้ด้านยาวไม่เกินนี้ (px) 0 = ไม่ย่อ */
  maxSide: number;
  format: BatchFormat;
  jpegQuality: number;
  dpi: number;
  /** ต่อท้ายชื่อไฟล์ */
  suffix: string;
}

export const BATCH_DEFAULTS: BatchSettings = {
  autoLevels: false,
  denoise: 0,
  enlarge: 'none',
  aiStrength: 1,
  skinSmooth: false,
  removeBg: 'none',
  maxSide: 0,
  format: 'png',
  jpegQuality: 92,
  dpi: 300,
  suffix: '-natta',
};

export const BATCH_MAX_FILES = 50;

/** คำสั่งประมวลผลภาพ (engine) ตามการตั้งค่า — ว่าง = ไม่ต้องใช้ engine (ย่อ/แปลงไฟล์อย่างเดียว) */
export function batchOps(s: BatchSettings): ImageProcessOp[] {
  const ops: ImageProcessOp[] = [];
  if (s.autoLevels) ops.push({ op: 'autoLevels' });
  if (s.denoise > 0) ops.push({ op: 'denoise', strength: s.denoise });
  const strength = Math.min(1, Math.max(0, s.aiStrength));
  if (s.enlarge === 'sharpen') ops.push({ op: 'upscaleAi', scale: 1, strength });
  else if (s.enlarge === 'x2' || s.enlarge === 'x4') ops.push({ op: 'upscaleAi', scale: s.enlarge === 'x2' ? 2 : 4, strength });
  // หลังขยาย: ทำที่ความละเอียดสุดท้าย — ผสมเฉพาะบริเวณโทนผิว ไม่สร้างใบหน้าใหม่
  if (s.skinSmooth) ops.push({ op: 'smoothSkin', strength: 0.5 });
  if (s.removeBg === 'ai') ops.push({ op: 'removeBackgroundAi' });
  else if (s.removeBg === 'color') ops.push({ op: 'removeBackgroundColor', tolerance: 40, feather: 1 });
  return ops;
}

/** ขนาดหลังย่อ (ไม่ขยาย) */
export function fitMaxSide(w: number, h: number, maxSide: number): { width: number; height: number } {
  const long = Math.max(w, h);
  if (!maxSide || maxSide <= 0 || long <= maxSide) return { width: w, height: h };
  const k = maxSide / long;
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** ชื่อไฟล์ผลลัพธ์ที่ไม่ซ้ำกัน (ตัดอักขระที่ใช้ในชื่อไฟล์ไม่ได้) */
export function batchFileName(original: string, s: Pick<BatchSettings, 'format' | 'suffix'>, used: Set<string>): string {
  const base = (original.replace(/\.[^.]+$/, '') || 'ภาพ').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(0, 80);
  const suffix = s.suffix.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(0, 30);
  const ext = s.format === 'jpg' ? 'jpg' : 'png';
  let name = `${base}${suffix}.${ext}`;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base}${suffix}-${i}.${ext}`;
  used.add(name.toLowerCase());
  return name;
}

/** คำเตือนการตั้งค่าที่ขัดกัน (แสดงให้ผู้ใช้เห็นก่อนเริ่ม) */
export function batchWarnings(s: BatchSettings): string[] {
  const w: string[] = [];
  if (s.removeBg !== 'none' && s.format === 'jpg') w.push('JPG ไม่มีพื้นโปร่งใส — ส่วนที่ตัดฉากออกจะเป็นสีขาว (เลือก PNG เพื่อเก็บพื้นโปร่งใส)');
  if ((s.enlarge === 'x2' || s.enlarge === 'x4') && s.maxSide > 0) w.push('ขยายแล้วย่อตามขนาดสูงสุด — ภาพที่ใหญ่เกินจะถูกย่อลงหลังขยาย');
  return w;
}
