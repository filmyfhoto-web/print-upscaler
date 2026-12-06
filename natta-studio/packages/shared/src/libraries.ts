/**
 * คลังกรอบรูปและฉากหลังสำเร็จรูป (สร้างเป็นรูปทรงเวกเตอร์/สีไล่เฉดจริง ไม่ใช่ภาพ — ขยายได้ทุกขนาดไม่แตก)
 * กรอบสร้างตามขนาดงานจริง ความหนาเป็นสัดส่วนของด้านสั้น
 */
import { newId, type Fill, type Layer, type ShapeLayer } from './document';

export type LibraryCategory = 'general' | 'memorial' | 'graduation' | 'id';

export interface FramePreset {
  id: string;
  label: string;
  category: LibraryCategory;
  /** สร้างเลเยอร์กรอบสำหรับพื้นที่ x,y,w,h (มม.) */
  build(x: number, y: number, w: number, h: number): Layer[];
}

export interface BackgroundPreset {
  id: string;
  label: string;
  category: LibraryCategory;
  fill: Fill;
}

const GOLD: Fill = {
  type: 'linear',
  angle: 45,
  stops: [
    { offset: 0, color: '#8C6A1F' },
    { offset: 0.35, color: '#F3D98B' },
    { offset: 0.55, color: '#C9A13E' },
    { offset: 0.8, color: '#F6E3A4' },
    { offset: 1, color: '#8A6519' },
  ],
};
const WOOD: Fill = {
  type: 'linear',
  angle: 30,
  stops: [
    { offset: 0, color: '#4A2C12' },
    { offset: 0.4, color: '#A0682F' },
    { offset: 0.7, color: '#7A4A1E' },
    { offset: 1, color: '#4A2C12' },
  ],
};

const f2 = (v: number) => String(Math.round(v * 1000) / 1000);

/** เส้นทางวงแหวนสี่เหลี่ยม (ขอบนอกตามเข็ม ขอบในทวนเข็ม → เจาะรูกลาง) — inset: บน ขวา ล่าง ซ้าย */
export function ringPath(w: number, h: number, inset: [number, number, number, number]): string {
  const [t, r, b, l] = inset;
  return `M 0 0 L ${f2(w)} 0 L ${f2(w)} ${f2(h)} L 0 ${f2(h)} Z M ${f2(l)} ${f2(t)} L ${f2(l)} ${f2(h - b)} L ${f2(w - r)} ${f2(h - b)} L ${f2(w - r)} ${f2(t)} Z`;
}

function base(name: string, x: number, y: number, w: number, h: number): Omit<ShapeLayer, 'shape' | 'fill' | 'stroke' | 'strokeWidth'> {
  return {
    id: newId('frm'),
    name,
    role: 'frame',
    type: 'shape',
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
    strokeDash: null,
    cornerRadius: 0,
  };
}

function ring(name: string, x: number, y: number, w: number, h: number, t: number | [number, number, number, number], fill: Fill): ShapeLayer {
  const ins: [number, number, number, number] = typeof t === 'number' ? [t, t, t, t] : t;
  return { ...base(name, x, y, w, h), shape: 'path', path: ringPath(w, h, ins), fill, stroke: null, strokeWidth: 0 };
}

function line(name: string, x: number, y: number, w: number, h: number, inset: number, color: string, width: number): ShapeLayer {
  return { ...base(name, x + inset, y + inset, w - 2 * inset, h - 2 * inset), shape: 'rect', fill: null, stroke: color, strokeWidth: width };
}

function poly(name: string, pts: Array<{ x: number; y: number }>, fill: Fill): ShapeLayer {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return {
    ...base(name, x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0),
    shape: 'polygon',
    points: pts.map((p) => ({ x: p.x - x0, y: p.y - y0 })),
    fill,
    stroke: null,
    strokeWidth: 0,
  };
}

export const FRAME_PRESETS: FramePreset[] = [
  {
    id: 'gold-classic',
    label: 'กรอบทองคลาสสิก',
    category: 'general',
    build: (x, y, w, h) => {
      const m = Math.min(w, h);
      const t = m * 0.055;
      return [ring('กรอบทอง', x, y, w, h, t, GOLD), line('เส้นในกรอบทอง', x, y, w, h, t + m * 0.004, '#5C4413', Math.max(0.2, m * 0.003))];
    },
  },
  {
    id: 'gold-double-line',
    label: 'เส้นคู่สีทอง',
    category: 'general',
    build: (x, y, w, h) => {
      const m = Math.min(w, h);
      return [line('เส้นทองนอก', x, y, w, h, m * 0.03, '#C9A54C', Math.max(0.3, m * 0.006)), line('เส้นทองใน', x, y, w, h, m * 0.045, '#C9A54C', Math.max(0.2, m * 0.0025))];
    },
  },
  {
    id: 'wood',
    label: 'กรอบไม้',
    category: 'general',
    build: (x, y, w, h) => {
      const m = Math.min(w, h);
      const t = m * 0.06;
      return [ring('กรอบไม้', x, y, w, h, t, WOOD), line('ขอบในกรอบไม้', x, y, w, h, t, '#2E1A0A', Math.max(0.2, m * 0.003))];
    },
  },
  {
    id: 'polaroid',
    label: 'ขอบขาวโพลารอยด์',
    category: 'general',
    build: (x, y, w, h) => {
      const m = Math.min(w, h);
      const t = m * 0.06;
      return [ring('ขอบขาว', x, y, w, h, [t, t, t * 3.5, t], '#FFFFFF'), line('เส้นขอบนอก', x, y, w, h, 0, '#D0D4D9', Math.max(0.2, m * 0.002))];
    },
  },
  {
    id: 'natta-corners',
    label: 'มุมฉากน้ำเงิน',
    category: 'general',
    build: (x, y, w, h) => {
      const m = Math.min(w, h);
      const a = m * 0.03;
      const L = m * 0.16;
      const t = m * 0.018;
      const out: Layer[] = [line('เส้นกรอบบาง', x, y, w, h, a, '#102A43', Math.max(0.2, m * 0.002))];
      const corners: Array<[number, number, number, number]> = [
        [x + a, y + a, 1, 1],
        [x + w - a, y + a, -1, 1],
        [x + a, y + h - a, 1, -1],
        [x + w - a, y + h - a, -1, -1],
      ];
      for (const [cx, cy, sx, sy] of corners)
        out.push(
          poly(
            'มุมกรอบ',
            [
              { x: cx, y: cy },
              { x: cx + sx * L, y: cy },
              { x: cx + sx * L, y: cy + sy * t },
              { x: cx + sx * t, y: cy + sy * t },
              { x: cx + sx * t, y: cy + sy * L },
              { x: cx, y: cy + sy * L },
            ],
            '#3F82C4',
          ),
        );
      return out;
    },
  },
  {
    id: 'memorial-black-ribbon',
    label: 'ไว้อาลัย ริบบิ้นดำ',
    category: 'memorial',
    build: (x, y, w, h) => {
      const m = Math.min(w, h);
      const t = m * 0.035;
      const s1 = m * 0.16;
      const s2 = m * 0.25;
      return [
        ring('กรอบดำ', x, y, w, h, t, '#111111'),
        line('เส้นทองใน', x, y, w, h, t + m * 0.006, '#C9A54C', Math.max(0.2, m * 0.003)),
        poly(
          'ริบบิ้นไว้อาลัย',
          [
            { x: x + w - s2, y },
            { x: x + w - s1, y },
            { x: x + w, y: y + s1 },
            { x: x + w, y: y + s2 },
          ],
          '#111111',
        ),
      ];
    },
  },
  {
    id: 'memorial-white-mat',
    label: 'ไว้อาลัย ขอบขาว-ดำ',
    category: 'memorial',
    build: (x, y, w, h) => {
      const m = Math.min(w, h);
      const t = m * 0.08;
      return [ring('ขอบขาว', x, y, w, h, t, '#FFFFFF'), line('เส้นดำนอก', x, y, w, h, m * 0.012, '#111111', Math.max(0.3, m * 0.006)), line('เส้นดำใน', x, y, w, h, t, '#111111', Math.max(0.2, m * 0.003))];
    },
  },
  {
    id: 'graduation-navy-gold',
    label: 'รับปริญญา กรมท่า-ทอง',
    category: 'graduation',
    build: (x, y, w, h) => {
      const m = Math.min(w, h);
      const t = m * 0.045;
      const d = m * 0.035;
      const out: Layer[] = [ring('กรอบกรมท่า', x, y, w, h, t, '#13294B'), line('เส้นทอง', x, y, w, h, t + m * 0.008, '#D4AF37', Math.max(0.3, m * 0.004))];
      const c = Math.max(t / 2, d); // จุดกลางมุมทอง (ไม่ล้นขอบงาน)
      for (const [cx, cy] of [
        [x + c, y + c],
        [x + w - c, y + c],
        [x + c, y + h - c],
        [x + w - c, y + h - c],
      ] as const)
        out.push(
          poly(
            'มุมทอง',
            [
              { x: cx, y: cy - d },
              { x: cx + d, y: cy },
              { x: cx, y: cy + d },
              { x: cx - d, y: cy },
            ],
            GOLD,
          ),
        );
      return out;
    },
  },
];

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  { id: 'white', label: 'ขาว', category: 'general', fill: '#FFFFFF' },
  { id: 'ivory', label: 'งาช้าง', category: 'general', fill: '#FAF3E3' },
  { id: 'id-blue', label: 'ฟ้ารูปติดบัตร', category: 'id', fill: '#3D7DCA' },
  { id: 'id-white-grey', label: 'ขาวเทาอ่อน', category: 'id', fill: '#EEF0F2' },
  { id: 'studio-blue', label: 'สตูดิโอน้ำเงิน', category: 'id', fill: { type: 'radial', angle: 0, stops: [{ offset: 0, color: '#7DB3E3' }, { offset: 1, color: '#1F4E79' }] } },
  { id: 'studio-grey', label: 'สตูดิโอเทา', category: 'id', fill: { type: 'radial', angle: 0, stops: [{ offset: 0, color: '#E3E3E3' }, { offset: 1, color: '#7A7F86' }] } },
  { id: 'memorial-sky', label: 'ฟ้าอ่อนไว้อาลัย', category: 'memorial', fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#BFD9F2' }, { offset: 1, color: '#FFFFFF' }] } },
  { id: 'memorial-soft-grey', label: 'เทานวลไว้อาลัย', category: 'memorial', fill: { type: 'radial', angle: 0, stops: [{ offset: 0, color: '#FFFFFF' }, { offset: 1, color: '#9AA3AD' }] } },
  { id: 'memorial-dark', label: 'ดำสุภาพ', category: 'memorial', fill: { type: 'radial', angle: 0, stops: [{ offset: 0, color: '#3A3F47' }, { offset: 1, color: '#0E1013' }] } },
  { id: 'graduation-navy', label: 'กรมท่ารับปริญญา', category: 'graduation', fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#0B1F3A' }, { offset: 1, color: '#2A4F80' }] } },
  { id: 'graduation-gold', label: 'ทองอบอุ่น', category: 'graduation', fill: { type: 'radial', angle: 0, stops: [{ offset: 0, color: '#FFF4D6' }, { offset: 1, color: '#D9A441' }] } },
  { id: 'pastel-pink', label: 'ชมพูพาสเทล', category: 'general', fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#FDE2E4' }, { offset: 1, color: '#FFFFFF' }] } },
  { id: 'fresh-green', label: 'เขียวสดชื่น', category: 'general', fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#DFF3E3' }, { offset: 1, color: '#8CC9A0' }] } },
  { id: 'natta-navy', label: 'น้ำเงิน NATTA', category: 'general', fill: { type: 'linear', angle: 120, stops: [{ offset: 0, color: '#102A43' }, { offset: 1, color: '#3F82C4' }] } },
];

export const LIBRARY_CATEGORY_LABEL: Record<LibraryCategory, string> = {
  general: 'ทั่วไป',
  memorial: 'ไว้อาลัย',
  graduation: 'รับปริญญา',
  id: 'รูปติดบัตร',
};

/** สร้างเลเยอร์กรอบให้เต็มงาน (รวมระยะตัดตกถ้า includeBleed) */
export function buildFrame(preset: FramePreset, widthMm: number, heightMm: number, bleedMm = 0, includeBleed = false): Layer[] {
  const b = includeBleed ? bleedMm : 0;
  return preset.build(-b, -b, widthMm + 2 * b, heightMm + 2 * b);
}

/** Fill → CSS background (ใช้แสดงตัวอย่าง) */
export function fillToCss(f: Fill): string {
  if (typeof f === 'string') return f;
  const stops = f.stops.map((s) => `${s.color} ${Math.round(s.offset * 100)}%`).join(', ');
  return f.type === 'radial' ? `radial-gradient(circle, ${stops})` : `linear-gradient(${(f.angle ?? 90) + 90}deg, ${stops})`;
}
