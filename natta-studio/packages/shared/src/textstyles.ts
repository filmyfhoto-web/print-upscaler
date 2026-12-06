/**
 * สไตล์ตัวอักษรสำเร็จรูป (กดครั้งเดียว) — สีไล่เฉด + เส้นขอบหลายชั้น + เงา เป็นค่าจริงของเลเยอร์ข้อความ แก้ต่อได้
 * "3D" = เงาแข็งเยื้องลงล่างขวาแบบตัวหนังสือนูน (ไม่ใช่โมเดล 3 มิติ)
 * ความหนาเส้นขอบ/ระยะเงาคิดเป็นสัดส่วนของขนาดตัวอักษร จึงได้หน้าตาเดียวกันทุกขนาด
 */
import type { Fill, Shadow, TextStroke } from './document';

export interface TextStylePreset {
  id: string;
  label: string;
  /** สีพื้นของการ์ดตัวอย่าง */
  tile: string;
  fill: Fill;
  /** เส้นขอบ: ความหนาเป็นสัดส่วนของความสูงตัวอักษร (ชั้นนอกสุดก่อน) */
  strokes: Array<{ color: string; ratio: number }>;
  /** เงา: ระยะ/เบลอเป็นสัดส่วนของความสูงตัวอักษร */
  shadow: { color: string; blur: number; offsetX: number; offsetY: number } | null;
}

const lin = (...colors: string[]): Fill => ({ type: 'linear', angle: 90, stops: colors.map((color, i) => ({ offset: i / (colors.length - 1), color })) });

export const TEXT_STYLE_PRESETS: TextStylePreset[] = [
  { id: 'gold-3d', label: 'ทอง 3D', tile: '#3A2E1F', fill: lin('#FFF1B8', '#E2B33C', '#B07A12'), strokes: [{ color: '#4A2F06', ratio: 0.09 }, { color: '#FFF6D5', ratio: 0.035 }], shadow: { color: '#1A1206', blur: 0, offsetX: 0.05, offsetY: 0.07 } },
  { id: 'chrome', label: 'เงินโครเมียม', tile: '#2A3441', fill: lin('#FFFFFF', '#B8C2CC', '#E9EEF2', '#7B8794'), strokes: [{ color: '#102A43', ratio: 0.08 }, { color: '#FFFFFF', ratio: 0.03 }], shadow: { color: '#0B1520', blur: 0, offsetX: 0.04, offsetY: 0.06 } },
  { id: 'red-gold', label: 'แดงทอง', tile: '#7A2229', fill: lin('#FFF3BF', '#FFD43B', '#F59F00'), strokes: [{ color: '#7A0E14', ratio: 0.1 }, { color: '#FFFFFF', ratio: 0.04 }], shadow: { color: '#3B0508', blur: 0, offsetX: 0.04, offsetY: 0.06 } },
  { id: 'neon-pink', label: 'นีออนชมพู', tile: '#36213D', fill: '#FFC2E2', strokes: [{ color: '#FF4FA3', ratio: 0.05 }], shadow: { color: '#FF4FA3', blur: 0.35, offsetX: 0, offsetY: 0 } },
  { id: 'green-gold', label: 'เขียวทอง', tile: '#254A38', fill: lin('#FFF3BF', '#F2C94C'), strokes: [{ color: '#123524', ratio: 0.09 }, { color: '#F8F1D5', ratio: 0.035 }], shadow: { color: '#081A11', blur: 0, offsetX: 0.04, offsetY: 0.06 } },
  { id: 'white-classic', label: 'ขาวคลาสสิก', tile: '#16273F', fill: '#FFFFFF', strokes: [{ color: '#102A43', ratio: 0.07 }], shadow: { color: '#00000066', blur: 0.08, offsetX: 0.03, offsetY: 0.05 } },
];

const PT_TO_MM = 25.4 / 72;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** ค่าจริงสำหรับเลเยอร์ข้อความขนาด fontSizePt */
export function textStyleValues(p: TextStylePreset, fontSizePt: number): { fill: Fill; strokes: TextStroke[]; shadow: Shadow | null } {
  const mm = fontSizePt * PT_TO_MM;
  return {
    fill: p.fill,
    strokes: p.strokes.map((s) => ({ color: s.color, width: r2(Math.max(0.1, s.ratio * mm)) })).sort((a, b) => b.width - a.width),
    shadow: p.shadow ? { color: p.shadow.color, blur: r2(p.shadow.blur * mm), offsetX: r2(p.shadow.offsetX * mm), offsetY: r2(p.shadow.offsetY * mm) } : null,
  };
}
