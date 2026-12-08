/**
 * สไตล์ตัวอักษรสำเร็จรูป (กดครั้งเดียว) — สีไล่เฉด + เส้นขอบหลายชั้น + เงา เป็นค่าจริงของเลเยอร์ข้อความ แก้ต่อได้
 * "3D" = เงาแข็งเยื้องลงล่างขวาแบบตัวหนังสือนูน (ไม่ใช่โมเดล 3 มิติ)
 * ความหนาเส้นขอบ/ระยะเงาคิดเป็นสัดส่วนของขนาดตัวอักษร จึงได้หน้าตาเดียวกันทุกขนาด
 */
import { z } from 'zod';
import { FillSchema, type Fill, type Shadow, type TextLayer, type TextStroke } from './document';

export interface TextStylePreset {
  id: string;
  label: string;
  /** หมวด (ใช้กรองในแผงสไตล์) */
  group?: TextStyleGroup;
  /** สีพื้นของการ์ดตัวอย่าง */
  tile: string;
  fill: Fill;
  /** เส้นขอบ: ความหนาเป็นสัดส่วนของความสูงตัวอักษร (ชั้นนอกสุดก่อน) */
  strokes: Array<{ color: string; ratio: number }>;
  /** เงา: ระยะ/เบลอเป็นสัดส่วนของความสูงตัวอักษร */
  shadow: { color: string; blur: number; offsetX: number; offsetY: number } | null;
}

export type TextStyleGroup = 'shop' | 'promo' | 'lux' | 'neon' | 'plain' | 'formal';
export const TEXT_STYLE_GROUPS: Array<{ id: TextStyleGroup; label: string }> = [
  { id: 'shop', label: 'ป้ายร้าน' },
  { id: 'promo', label: 'โปรโมชัน' },
  { id: 'lux', label: 'หรู/โลหะ' },
  { id: 'neon', label: 'นีออน' },
  { id: 'plain', label: 'เรียบ' },
  { id: 'formal', label: 'งานพิธี' },
];

const lin = (...colors: string[]): Fill => ({ type: 'linear', angle: 90, stops: colors.map((color, i) => ({ offset: i / (colors.length - 1), color })) });

export const TEXT_STYLE_PRESETS: TextStylePreset[] = [
  { id: 'gold-3d', group: 'lux', label: 'ทอง 3D', tile: '#3A2E1F', fill: lin('#FFF1B8', '#E2B33C', '#B07A12'), strokes: [{ color: '#4A2F06', ratio: 0.09 }, { color: '#FFF6D5', ratio: 0.035 }], shadow: { color: '#1A1206', blur: 0, offsetX: 0.05, offsetY: 0.07 } },
  { id: 'chrome', group: 'lux', label: 'เงินโครเมียม', tile: '#2A3441', fill: lin('#FFFFFF', '#B8C2CC', '#E9EEF2', '#7B8794'), strokes: [{ color: '#102A43', ratio: 0.08 }, { color: '#FFFFFF', ratio: 0.03 }], shadow: { color: '#0B1520', blur: 0, offsetX: 0.04, offsetY: 0.06 } },
  { id: 'red-gold', group: 'shop', label: 'แดงทอง', tile: '#7A2229', fill: lin('#FFF3BF', '#FFD43B', '#F59F00'), strokes: [{ color: '#7A0E14', ratio: 0.1 }, { color: '#FFFFFF', ratio: 0.04 }], shadow: { color: '#3B0508', blur: 0, offsetX: 0.04, offsetY: 0.06 } },
  { id: 'neon-pink', group: 'neon', label: 'นีออนชมพู', tile: '#36213D', fill: '#FFC2E2', strokes: [{ color: '#FF4FA3', ratio: 0.05 }], shadow: { color: '#FF4FA3', blur: 0.35, offsetX: 0, offsetY: 0 } },
  { id: 'green-gold', group: 'lux', label: 'เขียวทอง', tile: '#254A38', fill: lin('#FFF3BF', '#F2C94C'), strokes: [{ color: '#123524', ratio: 0.09 }, { color: '#F8F1D5', ratio: 0.035 }], shadow: { color: '#081A11', blur: 0, offsetX: 0.04, offsetY: 0.06 } },
  { id: 'white-classic', group: 'plain', label: 'ขาวคลาสสิก', tile: '#16273F', fill: '#FFFFFF', strokes: [{ color: '#102A43', ratio: 0.07 }], shadow: { color: '#00000066', blur: 0.08, offsetX: 0.03, offsetY: 0.05 } },
  // ----- ป้ายร้าน / อาหาร (ขอบหนาสองชั้น อ่านไกล) -----
  { id: 'shop-red-white', label: 'แดงขอบขาว', group: 'shop', tile: '#F2B705', fill: '#D7141E', strokes: [{ color: '#5A0A0E', ratio: 0.16 }, { color: '#FFFFFF', ratio: 0.1 }], shadow: { color: '#00000088', blur: 0.05, offsetX: 0.03, offsetY: 0.05 } },
  { id: 'shop-yellow-red', label: 'เหลืองขอบแดง', group: 'shop', tile: '#8E1218', fill: lin('#FFF7C2', '#FFD21F', '#F7A600'), strokes: [{ color: '#3B0508', ratio: 0.16 }, { color: '#D7141E', ratio: 0.1 }], shadow: { color: '#000000AA', blur: 0, offsetX: 0.04, offsetY: 0.06 } },
  { id: 'shop-white-red', label: 'ขาวขอบแดง', group: 'shop', tile: '#F7C948', fill: '#FFFFFF', strokes: [{ color: '#7A0E14', ratio: 0.15 }, { color: '#E02424', ratio: 0.09 }], shadow: { color: '#00000077', blur: 0.04, offsetX: 0.03, offsetY: 0.05 } },
  { id: 'shop-orange-brown', label: 'ส้มขอบน้ำตาล', group: 'shop', tile: '#FFF1D6', fill: lin('#FFE08A', '#FF9F1C', '#E8590C'), strokes: [{ color: '#4A2306', ratio: 0.14 }, { color: '#FFFFFF', ratio: 0.08 }], shadow: { color: '#00000066', blur: 0.04, offsetX: 0.03, offsetY: 0.05 } },
  { id: 'shop-cream-choc', label: 'ครีมช็อกโกแลต', group: 'shop', tile: '#C47A3D', fill: '#FFF4DE', strokes: [{ color: '#3E2010', ratio: 0.12 }], shadow: { color: '#2A140899', blur: 0, offsetX: 0.04, offsetY: 0.06 } },
  { id: 'shop-green-white', label: 'เขียวขอบขาว', group: 'shop', tile: '#FFE066', fill: '#1E8A3C', strokes: [{ color: '#0B3B18', ratio: 0.15 }, { color: '#FFFFFF', ratio: 0.09 }], shadow: { color: '#00000077', blur: 0.04, offsetX: 0.03, offsetY: 0.05 } },
  { id: 'shop-navy-yellow', label: 'น้ำเงินขอบเหลือง', group: 'shop', tile: '#FFFFFF', fill: '#123E7C', strokes: [{ color: '#0A1F3F', ratio: 0.15 }, { color: '#FFD21F', ratio: 0.09 }], shadow: { color: '#00000066', blur: 0.04, offsetX: 0.03, offsetY: 0.05 } },
  { id: 'shop-black-yellow', label: 'ดำบนเหลือง', group: 'shop', tile: '#FFD21F', fill: '#111111', strokes: [{ color: '#FFFFFF', ratio: 0.08 }], shadow: null },
  { id: 'shop-yellow-black', label: 'เหลืองขอบดำ', group: 'shop', tile: '#2B2B2B', fill: '#FFD21F', strokes: [{ color: '#000000', ratio: 0.12 }], shadow: { color: '#000000AA', blur: 0, offsetX: 0.04, offsetY: 0.05 } },
  { id: 'shop-coffee', label: 'ร้านกาแฟ', group: 'shop', tile: '#EADBC8', fill: lin('#8B5A2B', '#5C3A1A'), strokes: [{ color: '#FFF8EE', ratio: 0.07 }], shadow: { color: '#3E201066', blur: 0.06, offsetX: 0.02, offsetY: 0.04 } },
  { id: 'shop-bubble-tea', label: 'ชานม', group: 'shop', tile: '#FCE7F3', fill: lin('#FFFFFF', '#F9D7B5'), strokes: [{ color: '#7A4B2A', ratio: 0.13 }, { color: '#FFFFFF', ratio: 0.07 }], shadow: { color: '#7A4B2A55', blur: 0, offsetX: 0.03, offsetY: 0.05 } },
  // ----- โปรโมชัน / ลดราคา -----
  { id: 'promo-sale-red', label: 'ลดกระหน่ำ', group: 'promo', tile: '#111827', fill: lin('#FFFFFF', '#FFE3E3'), strokes: [{ color: '#FFD21F', ratio: 0.17 }, { color: '#E02424', ratio: 0.11 }], shadow: { color: '#000000CC', blur: 0, offsetX: 0.05, offsetY: 0.07 } },
  { id: 'promo-price', label: 'ราคาพิเศษ', group: 'promo', tile: '#FFF3BF', fill: lin('#FF6B6B', '#C81E1E'), strokes: [{ color: '#FFFFFF', ratio: 0.12 }, { color: '#7A0E14', ratio: 0.05 }], shadow: { color: '#00000066', blur: 0.05, offsetX: 0.03, offsetY: 0.05 } },
  { id: 'promo-new', label: 'มาใหม่', group: 'promo', tile: '#0B4F8A', fill: lin('#E7F5FF', '#74C0FC', '#1C7ED6'), strokes: [{ color: '#08203D', ratio: 0.14 }, { color: '#FFFFFF', ratio: 0.08 }], shadow: { color: '#000000AA', blur: 0, offsetX: 0.04, offsetY: 0.06 } },
  { id: 'promo-hot', label: 'ขายดี', group: 'promo', tile: '#1F1F1F', fill: lin('#FFF3BF', '#FF922B', '#E03131'), strokes: [{ color: '#3B0508', ratio: 0.13 }, { color: '#FFE066', ratio: 0.06 }], shadow: { color: '#FF6B0088', blur: 0.25, offsetX: 0, offsetY: 0 } },
  { id: 'promo-free', label: 'แถมฟรี', group: 'promo', tile: '#E8F7EE', fill: lin('#B2F2BB', '#2F9E44'), strokes: [{ color: '#0B3B18', ratio: 0.13 }, { color: '#FFFFFF', ratio: 0.07 }], shadow: { color: '#00000055', blur: 0, offsetX: 0.03, offsetY: 0.05 } },
  { id: 'promo-pink', label: 'หวานชมพู', group: 'promo', tile: '#FFF0F6', fill: lin('#FFFFFF', '#FFC9E0'), strokes: [{ color: '#C2255C', ratio: 0.13 }, { color: '#FFFFFF', ratio: 0.06 }], shadow: { color: '#A6194866', blur: 0, offsetX: 0.03, offsetY: 0.05 } },
  { id: 'promo-purple', label: 'ม่วงพาสเทล', group: 'promo', tile: '#F3F0FF', fill: lin('#FFFFFF', '#D0BFFF'), strokes: [{ color: '#5F3DC4', ratio: 0.13 }], shadow: { color: '#5F3DC455', blur: 0.05, offsetX: 0.02, offsetY: 0.04 } },
  // ----- หรู / โลหะ -----
  { id: 'lux-gold-black', label: 'ทองบนดำ', group: 'lux', tile: '#0E0E0E', fill: lin('#FFF6CC', '#E9C25B', '#9C6B12', '#F3D98B'), strokes: [{ color: '#3A2604', ratio: 0.06 }], shadow: { color: '#000000', blur: 0.1, offsetX: 0.02, offsetY: 0.04 } },
  { id: 'lux-gold-red', label: 'ทองขอบแดง', group: 'lux', tile: '#2A0A0C', fill: lin('#FFF6CC', '#F2C14E', '#B9851B'), strokes: [{ color: '#4A0A0E', ratio: 0.15 }, { color: '#C81E1E', ratio: 0.09 }, { color: '#FFE8A3', ratio: 0.035 }], shadow: { color: '#000000AA', blur: 0, offsetX: 0.04, offsetY: 0.06 } },
  { id: 'lux-rose-gold', label: 'โรสโกลด์', group: 'lux', tile: '#3A2A2E', fill: lin('#FFE3E0', '#E8A598', '#B76E79'), strokes: [{ color: '#4A2A30', ratio: 0.07 }], shadow: { color: '#00000088', blur: 0.06, offsetX: 0.02, offsetY: 0.04 } },
  { id: 'lux-bronze', label: 'ทองแดง', group: 'lux', tile: '#1E1A16', fill: lin('#FFD8A8', '#C0712B', '#7A3E0E'), strokes: [{ color: '#2B1606', ratio: 0.08 }, { color: '#FFE8CC', ratio: 0.03 }], shadow: { color: '#000000AA', blur: 0, offsetX: 0.03, offsetY: 0.05 } },
  { id: 'lux-silver-blue', label: 'เงินขอบน้ำเงิน', group: 'lux', tile: '#E9EEF5', fill: lin('#FFFFFF', '#C9D3DD', '#8A99A8'), strokes: [{ color: '#0A1F3F', ratio: 0.12 }, { color: '#3F82C4', ratio: 0.06 }], shadow: { color: '#00000066', blur: 0.04, offsetX: 0.02, offsetY: 0.04 } },
  { id: 'lux-white-gold', label: 'ขาวขอบทอง', group: 'lux', tile: '#1B2A3A', fill: '#FFFFFF', strokes: [{ color: '#7A5410', ratio: 0.1 }, { color: '#E2B33C', ratio: 0.06 }], shadow: { color: '#00000099', blur: 0.06, offsetX: 0.02, offsetY: 0.04 } },
  // ----- นีออน -----
  { id: 'neon-blue', label: 'นีออนฟ้า', group: 'neon', tile: '#0B1A2E', fill: '#D6F4FF', strokes: [{ color: '#22B8FF', ratio: 0.05 }], shadow: { color: '#22B8FF', blur: 0.35, offsetX: 0, offsetY: 0 } },
  { id: 'neon-green', label: 'นีออนเขียว', group: 'neon', tile: '#0C1F14', fill: '#E3FFE8', strokes: [{ color: '#2BE36B', ratio: 0.05 }], shadow: { color: '#2BE36B', blur: 0.35, offsetX: 0, offsetY: 0 } },
  { id: 'neon-yellow', label: 'นีออนเหลือง', group: 'neon', tile: '#1F1A08', fill: '#FFFBE0', strokes: [{ color: '#FFD60A', ratio: 0.05 }], shadow: { color: '#FFD60A', blur: 0.35, offsetX: 0, offsetY: 0 } },
  { id: 'neon-red', label: 'นีออนแดง', group: 'neon', tile: '#200A0C', fill: '#FFE3E3', strokes: [{ color: '#FF3B3B', ratio: 0.05 }], shadow: { color: '#FF3B3B', blur: 0.35, offsetX: 0, offsetY: 0 } },
  { id: 'neon-purple', label: 'นีออนม่วง', group: 'neon', tile: '#160E26', fill: '#F0E6FF', strokes: [{ color: '#B57BFF', ratio: 0.05 }], shadow: { color: '#B57BFF', blur: 0.35, offsetX: 0, offsetY: 0 } },
  { id: 'neon-orange', label: 'ไฟลุก', group: 'neon', tile: '#1A0D05', fill: lin('#FFF3BF', '#FFA94D'), strokes: [{ color: '#E8590C', ratio: 0.06 }], shadow: { color: '#FF6B00', blur: 0.3, offsetX: 0, offsetY: 0 } },
  // ----- เรียบ / อ่านง่าย -----
  { id: 'plain-black', label: 'ดำเรียบ', group: 'plain', tile: '#F4F4F4', fill: '#111111', strokes: [], shadow: null },
  { id: 'plain-white-shadow', label: 'ขาวเงานุ่ม', group: 'plain', tile: '#4A6A8A', fill: '#FFFFFF', strokes: [], shadow: { color: '#00000099', blur: 0.12, offsetX: 0.02, offsetY: 0.04 } },
  { id: 'plain-navy', label: 'กรมท่า', group: 'plain', tile: '#FAF9F6', fill: '#102A43', strokes: [], shadow: null },
  { id: 'plain-white-black', label: 'ขาวขอบดำ', group: 'plain', tile: '#7B8794', fill: '#FFFFFF', strokes: [{ color: '#000000', ratio: 0.08 }], shadow: null },
  { id: 'plain-black-white', label: 'ดำขอบขาว', group: 'plain', tile: '#7B8794', fill: '#111111', strokes: [{ color: '#FFFFFF', ratio: 0.08 }], shadow: null },
  // ----- งานพิธี / ไว้อาลัย / งานบุญ -----
  { id: 'formal-memorial', label: 'ไว้อาลัย', group: 'formal', tile: '#F2F2F2', fill: '#1A1A1A', strokes: [{ color: '#FFFFFF', ratio: 0.04 }], shadow: { color: '#00000033', blur: 0.06, offsetX: 0, offsetY: 0.02 } },
  { id: 'formal-memorial-white', label: 'ขาวบนดำ', group: 'formal', tile: '#111111', fill: '#F5F5F5', strokes: [], shadow: { color: '#FFFFFF33', blur: 0.1, offsetX: 0, offsetY: 0 } },
  { id: 'formal-merit-gold', label: 'งานบุญทอง', group: 'formal', tile: '#7A1E1E', fill: lin('#FFF6CC', '#F2C14E'), strokes: [{ color: '#5A1010', ratio: 0.07 }], shadow: { color: '#00000088', blur: 0.05, offsetX: 0.02, offsetY: 0.04 } },
  { id: 'formal-wedding', label: 'งานแต่ง', group: 'formal', tile: '#FFF5F7', fill: lin('#D9A5B3', '#A0526A'), strokes: [{ color: '#FFFFFF', ratio: 0.05 }], shadow: { color: '#A0526A44', blur: 0.08, offsetX: 0, offsetY: 0.03 } },
  { id: 'formal-graduation', label: 'รับปริญญา', group: 'formal', tile: '#0E2A4D', fill: lin('#FFF6CC', '#E2B33C'), strokes: [{ color: '#08182C', ratio: 0.07 }, { color: '#FFFFFF', ratio: 0.025 }], shadow: { color: '#00000099', blur: 0.05, offsetX: 0.02, offsetY: 0.04 } },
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

// ---------- สไตล์ที่ผู้ใช้บันทึกเอง ----------

/** สไตล์ข้อความที่ผู้ใช้บันทึกไว้ (เก็บเป็นสัดส่วนของขนาดตัวอักษร จึงใช้กับข้อความทุกขนาดได้) */
export const SavedTextStyleSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(40),
  fontFamily: z.string().min(1),
  fontWeight: z.union([z.number(), z.enum(['normal', 'bold'])]),
  fontStyle: z.enum(['normal', 'italic']).default('normal'),
  fill: FillSchema,
  strokes: z.array(z.object({ color: z.string(), ratio: z.number().min(0) })).max(8),
  shadow: z.object({ color: z.string(), blur: z.number().min(0), offsetX: z.number(), offsetY: z.number() }).nullable(),
  charSpacing: z.number().default(0),
  lineHeight: z.number().positive().default(1.3),
});
export type SavedTextStyle = z.infer<typeof SavedTextStyleSchema>;
export const SAVED_TEXT_STYLES_MAX = 24;

type StyleSource = Pick<TextLayer, 'fontFamily' | 'fontWeight' | 'fontStyle' | 'fill' | 'strokes' | 'shadow' | 'charSpacing' | 'lineHeight' | 'fontSize'>;

const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** เก็บสไตล์จากเลเยอร์ข้อความ (ไม่เก็บตัวข้อความ) */
export function captureTextStyle(layer: StyleSource, label: string, id: string): SavedTextStyle {
  const mm = Math.max(0.01, layer.fontSize * PT_TO_MM);
  return SavedTextStyleSchema.parse({
    id,
    label: label.trim().slice(0, 40) || 'สไตล์ของฉัน',
    fontFamily: layer.fontFamily,
    fontWeight: layer.fontWeight,
    fontStyle: layer.fontStyle,
    fill: layer.fill,
    strokes: layer.strokes.slice(0, 8).map((s) => ({ color: s.color, ratio: r4(s.width / mm) })),
    shadow: layer.shadow ? { color: layer.shadow.color, blur: r4(layer.shadow.blur / mm), offsetX: r4(layer.shadow.offsetX / mm), offsetY: r4(layer.shadow.offsetY / mm) } : null,
    charSpacing: layer.charSpacing,
    lineHeight: layer.lineHeight,
  });
}

/** ค่าจริงของสไตล์ที่บันทึกไว้ สำหรับข้อความขนาด fontSizePt */
export function savedTextStyleValues(s: SavedTextStyle, fontSizePt: number) {
  const mm = fontSizePt * PT_TO_MM;
  return {
    fontFamily: s.fontFamily,
    fontWeight: s.fontWeight,
    fontStyle: s.fontStyle,
    charSpacing: s.charSpacing,
    lineHeight: s.lineHeight,
    fill: s.fill,
    strokes: s.strokes.map((x) => ({ color: x.color, width: r2(Math.max(0.1, x.ratio * mm)) })).sort((a, b) => b.width - a.width) as TextStroke[],
    shadow: s.shadow ? ({ color: s.shadow.color, blur: r2(s.shadow.blur * mm), offsetX: r2(s.shadow.offsetX * mm), offsetY: r2(s.shadow.offsetY * mm) } as Shadow) : null,
  };
}

/** อ่านรายการสไตล์ที่บันทึกไว้ (ข้ามรายการที่เสีย) */
export function parseSavedTextStyles(raw: unknown): SavedTextStyle[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedTextStyle[] = [];
  for (const item of raw) {
    const r = SavedTextStyleSchema.safeParse(item);
    if (r.success) out.push(r.data);
  }
  return out.slice(0, SAVED_TEXT_STYLES_MAX);
}
