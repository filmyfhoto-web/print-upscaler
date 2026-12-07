/**
 * จัดภาพบุคคล (ภาพรับปริญญา / เปลี่ยนชุด / ภาพหน้าศพ) — ประกอบภาพในเครื่อง ไม่ใช้ AI สร้างภาพ
 * คนที่ตัดฉากแล้ว (พิกเซลเดิม 100%, preserveOriginal) + ฉากหลัง + ชุดจากคลังของร้าน (วางทับ ปรับตำแหน่งเอง) + กรอบ + ข้อความจริง
 */
import { createEmptyDocument, newId, type DesignDocument, type Fill, type ImageLayer, type Layer, type TextLayer } from './document';
import { BACKGROUND_PRESETS, FRAME_PRESETS, buildFrame } from './libraries';

export type PortraitMode = 'graduation' | 'outfit' | 'memorial';

export interface PortraitSize {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
}
const inch = (w: number, h: number, id: string): PortraitSize => ({ id, label: `${w}×${h} นิ้ว`, widthMm: Math.round(w * 254) / 10, heightMm: Math.round(h * 254) / 10 });
export const PORTRAIT_SIZES: PortraitSize[] = [
  inch(4, 6, '4x6'),
  inch(5, 7, '5x7'),
  inch(8, 10, '8x10'),
  { id: 'a4', label: 'A4', widthMm: 210, heightMm: 297 },
  inch(10, 12, '10x12'),
  inch(12, 15, '12x15'),
  inch(12, 18, '12x18'),
  inch(15, 21, '15x21'),
  inch(20, 24, '20x24'),
];

export interface PortraitModeInfo {
  id: PortraitMode;
  title: string;
  sizeId: string;
  backgroundId: string;
  frameId: string | null;
  /** ตัวอย่างข้อความแต่ละบรรทัด (placeholder ไม่ใส่ลงงานถ้าเว้นว่าง) */
  lineHints: string[];
}
export const PORTRAIT_MODES: PortraitModeInfo[] = [
  { id: 'graduation', title: 'ภาพรับปริญญา', sizeId: '8x10', backgroundId: 'graduation-navy', frameId: 'graduation-navy-gold', lineHints: ['ชื่อ-นามสกุล บัณฑิต', 'ปริญญา / คณะ', 'มหาวิทยาลัย · ปีการศึกษา'] },
  { id: 'outfit', title: 'เปลี่ยนชุด', sizeId: '4x6', backgroundId: 'studio-blue', frameId: null, lineHints: ['ข้อความ (ถ้ามี)'] },
  { id: 'memorial', title: 'ภาพหน้าศพ', sizeId: '12x18', backgroundId: 'memorial-soft-grey', frameId: 'memorial-black-ribbon', lineHints: ['ชื่อ-นามสกุล ผู้วายชนม์', 'ชาตะ … มรณะ …'] },
];
export function portraitMode(id: PortraitMode): PortraitModeInfo {
  return PORTRAIT_MODES.find((m) => m.id === id) ?? PORTRAIT_MODES[0]!;
}

export interface PortraitImage {
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  /** ส่วนที่มีภาพจริง (ตัดขอบโปร่งใส) — พิกเซลของไฟล์ */
  crop?: { x: number; y: number; width: number; height: number } | null;
}
export interface PortraitInput {
  mode: PortraitMode;
  name: string;
  widthMm: number;
  heightMm: number;
  dpi?: number;
  person: PortraitImage;
  background: Fill;
  frameId: string | null;
  outfit?: PortraitImage | null;
  lines: string[];
  fontFamily?: string;
}

/** ฉากสีเข้มหรือไม่ (เลือกสีตัวหนังสือให้อ่านง่าย) */
export function isDarkFill(f: Fill): boolean {
  const colors = typeof f === 'string' ? [f] : f.stops.map((s) => s.color);
  const lum =
    colors
      .map((c) => {
        const h = c.replace('#', '');
        const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16);
        return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
      })
      .reduce((a, b) => a + b, 0) / colors.length;
  return lum < 140;
}

const MM_PER_PT = 25.4 / 72;

/** สร้างงานจัดภาพบุคคล — คนอยู่กลาง ชิดล่าง (เหนือแถบข้อความ) ไม่บิดสัดส่วน */
export function buildPortraitDocument(input: PortraitInput): DesignDocument {
  const W = input.widthMm;
  const H = input.heightMm;
  const doc = createEmptyDocument(input.name, W, H, input.dpi ?? 300, 3);
  doc.background = input.background;
  const m = Math.min(W, H);
  const frame = input.frameId ? (FRAME_PRESETS.find((f) => f.id === input.frameId) ?? null) : null;
  const inset = frame ? m * 0.09 : m * 0.03;
  const lines = input.lines.map((l) => l.trim()).filter(Boolean);
  doc.requiredTexts = lines;

  // แถบข้อความด้านล่าง: บรรทัดแรก (ชื่อ) ใหญ่กว่า
  const nameMm = m * 0.06;
  const subMm = nameMm * 0.62;
  const gap = m * 0.015;
  const textH = lines.length ? nameMm * 1.3 + (lines.length - 1) * subMm * 1.35 + gap * 2 : 0;

  const areaX = inset;
  const areaY = inset;
  const areaW = W - 2 * inset;
  const areaH = H - 2 * inset - textH;
  const p = input.person;
  const pw = p.crop?.width ?? p.naturalWidth;
  const ph = p.crop?.height ?? p.naturalHeight;
  const k = Math.min(areaW / pw, (areaH * 0.95) / ph);
  const personW = pw * k;
  const personH = ph * k;
  const personX = areaX + (areaW - personW) / 2;
  const personY = areaY + areaH - personH; // ชิดล่างของพื้นที่ภาพ
  const layers: Layer[] = [];
  const img = (id: string, name: string, role: ImageLayer['role'], im: PortraitImage, x: number, y: number, w: number, h: number, preserve: boolean): ImageLayer => ({
    id: newId(id),
    name,
    role,
    type: 'image',
    src: im.src,
    naturalWidth: im.naturalWidth,
    naturalHeight: im.naturalHeight,
    crop: im.crop ?? null,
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
    preserveOriginal: preserve,
    cornerRadius: 0,
  } as ImageLayer);
  layers.push(img('img', 'บุคคล (ภาพจริง)', 'photo', p, personX, personY, personW, personH, true));

  // ชุด: วางทับลำตัว (ครึ่งล่างของคน) กว้างเท่าคน — พนักงานลากปรับให้พอดีคอเสื้อ
  if (input.outfit) {
    const o = input.outfit;
    const ow0 = o.crop?.width ?? o.naturalWidth;
    const oh0 = o.crop?.height ?? o.naturalHeight;
    const ow = personW * 1.05;
    const oh = (ow * oh0) / ow0;
    const ox = personX + (personW - ow) / 2;
    const oy = personY + personH * 0.55; // เริ่มราวไหล่ (ภาพครึ่งตัว) ส่วนที่เกินล่างจะถูกตัดตามขอบงาน
    layers.push(img('outfit', 'ชุด (ลากปรับให้พอดีคอ)', 'graphic', o, ox, oy, ow, oh, false));
  }

  if (frame) layers.push(...buildFrame(frame, W, H, doc.bleedMm, false));

  const color = isDarkFill(input.background) ? '#FFFFFF' : '#102A43';
  let y = H - inset - textH + gap;
  lines.forEach((t, i) => {
    const sizeMm = i === 0 ? nameMm : subMm;
    const h = sizeMm * (i === 0 ? 1.3 : 1.35);
    const layer: TextLayer = {
      id: newId('txt'),
      name: i === 0 ? 'ชื่อ' : `ข้อความ ${i + 1}`,
      role: 'text',
      type: 'text',
      text: t,
      fontFamily: input.fontFamily ?? 'Sarabun',
      fontSize: Math.round((sizeMm / MM_PER_PT) * 10) / 10,
      fontWeight: i === 0 ? 700 : 400,
      fontStyle: 'normal',
      fill: color,
      textAlign: 'center',
      lineHeight: 1.2,
      charSpacing: 0,
      underline: false,
      strokes: [],
      curve: 0,
      x: inset,
      y,
      width: W - 2 * inset,
      height: h,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      flipX: false,
      flipY: false,
    };
    layers.push(layer);
    y += h;
  });
  doc.layers = layers;
  return doc;
}

export function backgroundFill(id: string): Fill {
  return BACKGROUND_PRESETS.find((b) => b.id === id)?.fill ?? '#FFFFFF';
}

/** หาขอบเขตส่วนที่ไม่โปร่งใสของภาพ RGBA (ใช้ตัดขอบว่างของภาพที่ตัดฉากแล้ว) */
export function alphaBounds(data: ArrayLike<number>, width: number, height: number, threshold = 16): { x: number; y: number; width: number; height: number } | null {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3]! > threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}
