import type { ImageProcessOp } from './api';

/** ตั้งค่าซ่อมภาพเก่า (Photo Studio → ซ่อมภาพเก่า) */
export interface RestoreSettings {
  /** ลบฝุ่น/คราบจุด 0 = ปิด, 1–3 = เบา/กลาง/แรง */
  dust: 0 | 1 | 2 | 3;
  scratches: boolean;
  /** แก้ภาพอมสี 0–100 (%) */
  color: number;
  levels: boolean;
  /** ลดเกรน 0 = ปิด */
  grain: 0 | 1 | 2;
  bw: boolean;
  ai: 'off' | 'sharpen' | 'x2' | 'x4';
  /** ความแรง AI (%) — ใช้ได้ไม่เกิน AI_PORTRAIT_MAX */
  aiStrength: number;
  dpi: number;
}

export const RESTORE_DEFAULTS: RestoreSettings = { dust: 2, scratches: true, color: 80, levels: true, grain: 0, bw: false, ai: 'off', aiStrength: 50, dpi: 300 };

/** ภาพบุคคล: จำกัดความแรง AI (ไม่ให้ AI เปลี่ยนหน้าตา) */
export const AI_PORTRAIT_MAX = 0.6;

/** ลำดับคงที่: ฝุ่น/รอยขีด (ก่อน ตอนจุดยังเด่น) → ลดเกรน → แสง → สี → ขาวดำ → AI ปรับชัด/ขยาย (ท้ายสุด) */
export function restoreOps(s: RestoreSettings): ImageProcessOp[] {
  const ops: ImageProcessOp[] = [];
  if (s.dust) ops.push({ op: 'removeDust', strength: s.dust, scratches: s.scratches });
  if (s.grain) ops.push({ op: 'denoise', strength: s.grain });
  if (s.levels) ops.push({ op: 'autoLevels' });
  if (s.color > 0 && !s.bw) ops.push({ op: 'whiteBalance', strength: Math.min(1, s.color / 100) });
  if (s.bw) ops.push({ op: 'adjust', saturation: 0 });
  if (s.ai !== 'off') ops.push({ op: 'upscaleAi', scale: s.ai === 'x4' ? 4 : s.ai === 'x2' ? 2 : 1, strength: Math.min(AI_PORTRAIT_MAX, Math.max(0, s.aiStrength / 100)) });
  return ops;
}
