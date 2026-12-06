/**
 * แทนข้อความในภาพด้วยตัวอักษรจริง — คำนวณตำแหน่ง/ขนาดเลเยอร์ข้อความให้ทับตำแหน่งข้อความเดิมในภาพ
 * (ข้อความเป็นเลเยอร์จริงเสมอ คมทุกขนาด และเป็นตัวอักษรที่ผู้ใช้ตรวจแล้วทุกตัว — กฎข้อ 7)
 */
import { newId, type ImageLayer, type Layer, type ShapeLayer, type TextLayer } from './document';
import { mmToPt } from './units';

export interface PxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** ส่วนของภาพที่มองเห็นบนงาน (พิกเซลของไฟล์ภาพ) */
export function visibleImageRect(layer: Pick<ImageLayer, 'crop' | 'naturalWidth' | 'naturalHeight'>): PxRect {
  return layer.crop ?? { x: 0, y: 0, width: layer.naturalWidth, height: layer.naturalHeight };
}

/** แปลงกรอบพิกเซลของไฟล์ภาพ → กรอบ มม. บนงาน (รองรับครอปและพลิก; ภาพที่หมุนอยู่ต้องหมุนกลับก่อน) */
export function imageRectToDocMm(layer: Pick<ImageLayer, 'x' | 'y' | 'width' | 'height' | 'crop' | 'naturalWidth' | 'naturalHeight' | 'flipX' | 'flipY'>, r: PxRect): PxRect {
  const v = visibleImageRect(layer);
  const sx = layer.width / v.width;
  const sy = layer.height / v.height;
  let lx = (r.x - v.x) * sx;
  let ly = (r.y - v.y) * sy;
  const w = r.width * sx;
  const h = r.height * sy;
  if (layer.flipX) lx = layer.width - lx - w;
  if (layer.flipY) ly = layer.height - ly - h;
  return { x: layer.x + lx, y: layer.y + ly, width: w, height: h };
}

export interface TextReplacementInput {
  image: Pick<ImageLayer, 'x' | 'y' | 'width' | 'height' | 'crop' | 'naturalWidth' | 'naturalHeight' | 'flipX' | 'flipY'>;
  /** กรอบหมึกของข้อความเดิม (พิกเซลของไฟล์ภาพ) */
  ink: PxRect;
  text: string;
  textColor: string;
  backgroundColor: string;
  fontFamily: string;
  fontWeight: number;
  /** ขนาดข้อความที่วัดจากฟอนต์จริง หน่วย em: ความกว้างบรรทัดที่ยาวที่สุด และความสูงหมึกรวมทุกบรรทัด */
  measure: { widthEm: number; heightEm: number };
  lineHeight?: number;
  /** วางกล่องสีพื้นทับข้อความเดิมไว้ใต้ข้อความใหม่ */
  cover: boolean;
}

/** สร้างเลเยอร์ (กล่องสีพื้น + ข้อความ) ให้ข้อความใหม่มีขนาดและตำแหน่งตรงกับข้อความเดิม */
export function buildTextReplacement(input: TextReplacementInput): Layer[] {
  const box = imageRectToDocMm(input.image, input.ink);
  const lh = input.lineHeight ?? 1.2;
  const wEm = Math.max(0.1, input.measure.widthEm);
  const hEm = Math.max(0.1, input.measure.heightEm);
  // ขนาดตัวอักษรให้พอดีทั้งกว้างและสูง (ใช้ค่าที่เล็กกว่า เพื่อไม่ล้นกรอบเดิม)
  const fontMm = Math.max(0.5, Math.min(box.width / wEm, box.height / hEm));
  const lines = Math.max(1, input.text.split('\n').length);
  const textH = fontMm * lh * lines;
  const textW = Math.max(box.width, wEm * fontMm) * 1.04;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const out: Layer[] = [];
  if (input.cover) {
    const pad = Math.max(0.3, box.height * 0.12);
    const shape: ShapeLayer = {
      id: newId('shp'),
      name: 'พื้นทับข้อความเดิม',
      role: 'graphic',
      type: 'shape',
      shape: 'rect',
      x: box.x - pad,
      y: box.y - pad,
      width: box.width + 2 * pad,
      height: box.height + 2 * pad,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      flipX: false,
      flipY: false,
      shadow: null,
      fill: input.backgroundColor,
      stroke: null,
      strokeWidth: 0,
      strokeDash: null,
      cornerRadius: 0,
    };
    out.push(shape);
  }
  const text: TextLayer = {
    id: newId('txt'),
    name: '',
    role: 'text',
    type: 'text',
    text: input.text,
    x: cx - textW / 2,
    y: cy - textH / 2,
    width: textW,
    height: textH,
    rotation: 0,
    opacity: 1,
    locked: false,
    visible: true,
    flipX: false,
    flipY: false,
    shadow: null,
    fontFamily: input.fontFamily,
    fontSize: Math.round(mmToPt(fontMm) * 10) / 10,
    fontWeight: input.fontWeight,
    fontStyle: 'normal',
    fill: input.textColor,
    textAlign: 'center',
    lineHeight: lh,
    charSpacing: 0,
    underline: false,
    strokes: [],
    curve: 0,
  };
  out.push(text);
  return out;
}
