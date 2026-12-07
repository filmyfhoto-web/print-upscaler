/** หน่วยความยาวที่รองรับ ภายในเอกสารทุกอย่างเก็บเป็นมิลลิเมตร */
export type LengthUnit = 'mm' | 'cm' | 'in' | 'px';

export const MM_PER_INCH = 25.4;
export const MM_PER_PT = MM_PER_INCH / 72;

export const UNIT_LABELS_TH: Record<LengthUnit, string> = {
  mm: 'มิลลิเมตร',
  cm: 'เซนติเมตร',
  in: 'นิ้ว',
  px: 'พิกเซล',
};

/** แปลงค่าจากหน่วยใด ๆ เป็นมิลลิเมตร (px ต้องระบุ dpi) */
export function toMm(value: number, unit: LengthUnit, dpi = 300): number {
  switch (unit) {
    case 'mm': return value;
    case 'cm': return value * 10;
    case 'in': return value * MM_PER_INCH;
    case 'px': return (value / dpi) * MM_PER_INCH;
  }
}

/** แปลงมิลลิเมตรเป็นหน่วยที่ต้องการ */
export function fromMm(mm: number, unit: LengthUnit, dpi = 300): number {
  switch (unit) {
    case 'mm': return mm;
    case 'cm': return mm / 10;
    case 'in': return mm / MM_PER_INCH;
    case 'px': return (mm / MM_PER_INCH) * dpi;
  }
}

/** จำนวนพิกเซลจริงของความยาว mm ที่ dpi กำหนด (ปัดเป็นจำนวนเต็ม) */
export function mmToPx(mm: number, dpi: number): number {
  return Math.round((mm / MM_PER_INCH) * dpi);
}

export function pxToMm(px: number, dpi: number): number {
  return (px / dpi) * MM_PER_INCH;
}

export function ptToMm(pt: number): number {
  return pt * MM_PER_PT;
}

export function mmToPt(mm: number): number {
  return mm / MM_PER_PT;
}

/** จัดรูปแบบตัวเลขพร้อมหน่วยสำหรับแสดงผล */
export function formatLength(mm: number, unit: LengthUnit, dpi = 300): string {
  const v = fromMm(mm, unit, dpi);
  const digits = unit === 'px' ? 0 : unit === 'mm' ? 1 : 2;
  return `${Number(v.toFixed(digits)).toLocaleString('th-TH')} ${unit === 'in' ? 'นิ้ว' : unit === 'cm' ? 'ซม.' : unit === 'mm' ? 'มม.' : 'px'}`;
}
