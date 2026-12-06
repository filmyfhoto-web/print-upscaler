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
