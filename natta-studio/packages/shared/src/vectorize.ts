import type { VectorizeParams } from './api';

/**
 * ตัวเลือกหน้า "แปลงเป็นเวกเตอร์" แบบเลือกง่าย
 * ชุดสีของเครื่องลากเส้นนับสีพื้นหลัง (สีที่ติดขอบภาพ) ด้วย — หน้าจอให้เลือกเป็น "จำนวนสีหมึก" แล้วบวกพื้นหลังให้ 1 สี
 */
export const VECTOR_INK_OPTIONS = [0, 1, 2, 3, 4, 6, 8] as const;
/** จำนวนสีสูงสุดที่เครื่องลากเส้นรับ (รวมพื้นหลัง) */
export const VECTOR_MAX_COLORS = 16;

/** จำนวนสีหมึก (0 = อัตโนมัติ) → ค่า colors ที่ส่งให้เครื่องลากเส้น */
export function inkToColors(ink: number): number {
  if (!ink || ink < 1) return 0;
  return Math.min(VECTOR_MAX_COLORS, Math.round(ink) + 1);
}
/** ค่า colors → จำนวนสีหมึก (0 = อัตโนมัติ) */
export function colorsToInk(colors: number): number {
  return colors >= 2 ? Math.min(VECTOR_MAX_COLORS, Math.round(colors)) - 1 : 0;
}

export type VectorModeId = 'flat' | 'bw' | 'multi';
export interface VectorMode {
  id: VectorModeId;
  title: string;
  desc: string;
  /** ค่าที่ตั้งให้เมื่อเลือกแบบนี้ */
  ink: number;
  detail: VectorizeParams['detail'];
}
export const VECTOR_MODES: VectorMode[] = [
  { id: 'flat', title: 'โลโก้สีเรียบ', desc: 'โลโก้ทั่วไป สีไม่กี่สี ขอบคม', ink: 0, detail: 'medium' },
  { id: 'bw', title: 'ขาวดำ', desc: 'หมึกสีเดียว — ตรายาง ลายเส้น ตัวหนังสือ', ink: 1, detail: 'high' },
  { id: 'multi', title: 'หลายสี', desc: 'กราฟิก/การ์ตูนหลายสี เก็บรายละเอียด', ink: 8, detail: 'high' },
];

/** แบบที่ตรงกับค่าปัจจุบัน (ถ้าปรับเองจนไม่ตรงแบบใด → null) */
export function vectorModeOf(p: Pick<VectorizeParams, 'colors' | 'detail'>): VectorModeId | null {
  const ink = colorsToInk(p.colors);
  return VECTOR_MODES.find((m) => m.ink === ink && m.detail === p.detail)?.id ?? null;
}
/** ค่าที่ต้องตั้งเมื่อกดเลือกแบบ */
export function applyVectorMode(id: VectorModeId): Pick<VectorizeParams, 'colors' | 'detail'> {
  const m = VECTOR_MODES.find((x) => x.id === id) ?? VECTOR_MODES[0]!;
  return { colors: inkToColors(m.ink), detail: m.detail };
}
