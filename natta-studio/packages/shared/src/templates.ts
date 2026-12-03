import { type DesignDocument, type Layer, type TextLayer, type ShapeLayer, parseDocument, newId } from './document';
import { MM_PER_INCH } from './units';

export const TEMPLATE_CATEGORIES = [
  { id: 'school', label: 'ป้ายโรงเรียน' },
  { id: 'vinyl', label: 'ป้ายไวนิล' },
  { id: 'restaurant', label: 'ป้ายร้านอาหาร' },
  { id: 'pr', label: 'ป้ายประชาสัมพันธ์' },
  { id: 'government', label: 'ป้ายราชการ' },
  { id: 'infographic', label: 'อินโฟกราฟิก' },
  { id: 'sticker', label: 'สติ๊กเกอร์' },
  { id: 'memorial', label: 'รูปหน้าศพ Film-AI-Studio' },
  { id: 'wreath', label: 'ป้ายพวงหรีด' },
  { id: 'ceremony', label: 'ป้ายงานพิธี' },
  { id: 'businesscard', label: 'นามบัตร' },
] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number]['id'];

export interface TemplateDef {
  id: string;
  category: TemplateCategory;
  name: string;
  description: string;
  build: () => DesignDocument;
}

type TextOpts = Partial<Omit<TextLayer, 'type' | 'text'>>;
type ShapeOpts = Partial<Omit<ShapeLayer, 'type'>>;

function text(text: string, x: number, y: number, w: number, h: number, o: TextOpts = {}): TextLayer {
  return {
    id: newId('txt'),
    name: o.name ?? text.split('\n')[0]!.slice(0, 24),
    role: 'text',
    type: 'text',
    text,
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
    fontFamily: 'Sarabun',
    fontSize: 24,
    fontWeight: 600,
    fontStyle: 'normal',
    fill: '#102A43',
    textAlign: 'center',
    lineHeight: 1.25,
    charSpacing: 0,
    underline: false,
    strokes: [],
    curve: 0,
    ...o,
  };
}

function rect(x: number, y: number, w: number, h: number, o: ShapeOpts = {}): ShapeLayer {
  return {
    id: newId('shp'),
    name: o.name ?? 'สี่เหลี่ยม',
    role: 'graphic',
    type: 'shape',
    shape: 'rect',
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
    fill: '#3F82C4',
    stroke: null,
    strokeWidth: 0,
    strokeDash: null,
    cornerRadius: 0,
    ...o,
  };
}

function ellipse(x: number, y: number, w: number, h: number, o: ShapeOpts = {}): ShapeLayer {
  return rect(x, y, w, h, { name: 'วงรี', ...o, shape: 'ellipse' });
}

/** กรอบสำหรับวางรูป (placeholder) ผู้ใช้ลากรูปมาแทนได้ */
function photoSlot(x: number, y: number, w: number, h: number, name = 'วางรูปภาพที่นี่', round = false): ShapeLayer {
  return rect(x, y, w, h, {
    name,
    role: 'photo',
    shape: round ? 'ellipse' : 'rect',
    fill: '#D9E2EC',
    stroke: '#9FB3C8',
    strokeWidth: Math.max(1, Math.min(w, h) * 0.01),
    strokeDash: [6, 4],
  });
}

const pt = (mm: number) => Math.round((mm / 25.4) * 72);

function doc(name: string, w: number, h: number, dpi: number, background: DesignDocument['background'], layers: Layer[], bleedMm = 3): DesignDocument {
  return parseDocument({
    name,
    size: { widthMm: w, heightMm: h, dpi },
    bleedMm,
    safeMm: Math.max(5, Math.round(Math.min(w, h) * 0.03)),
    background,
    layers,
  });
}

const grad = (a: string, b: string, angle = 90) => ({ type: 'linear' as const, angle, stops: [{ offset: 0, color: a }, { offset: 1, color: b }] });

export const BUILTIN_TEMPLATES: TemplateDef[] = [
  {
    id: 'school-welcome',
    category: 'school',
    name: 'ป้ายต้อนรับโรงเรียน 300×100',
    description: 'ป้ายไวนิลแนวนอน ต้อนรับ/ประชาสัมพันธ์โรงเรียน',
    build: () => {
      const W = 3000, H = 1000;
      return doc('ป้ายโรงเรียน', W, H, 100, grad('#FFFFFF', '#E3F0FB'), [
        rect(0, 0, W, 160, { name: 'แถบบน', fill: '#102A43' }),
        rect(0, H - 120, W, 120, { name: 'แถบล่าง', fill: '#3F82C4' }),
        photoSlot(100, 220, 560, 560, 'ตราโรงเรียน', true),
        text('โรงเรียนตัวอย่างวิทยา', 750, 230, 2150, 220, { fontFamily: 'Kanit', fontWeight: 700, fontSize: pt(170), fill: '#102A43', strokes: [{ color: '#FFFFFF', width: 12 }] }),
        text('ยินดีต้อนรับ ผู้ปกครองและนักเรียนทุกท่าน', 750, 500, 2150, 150, { fontFamily: 'Prompt', fontWeight: 500, fontSize: pt(100), fill: '#3F82C4' }),
        text('สังกัดสำนักงานเขตพื้นที่การศึกษา', 750, 700, 2150, 100, { fontSize: pt(60), fontWeight: 400 }),
      ]);
    },
  },
  {
    id: 'vinyl-sale',
    category: 'vinyl',
    name: 'ไวนิลโปรโมชั่น 240×120',
    description: 'ป้ายลดราคา ตัวหนังสือใหญ่ เส้นขอบหนา',
    build: () => {
      const W = 2400, H = 1200;
      return doc('ไวนิลโปรโมชั่น', W, H, 100, grad('#102A43', '#3F82C4', 45), [
        ellipse(1500, -300, 1300, 1300, { name: 'วงกลมตกแต่ง', fill: '#FFFFFF', opacity: 0.08 }),
        text('ลดราคาพิเศษ', 150, 180, 1500, 300, { fontFamily: 'Kanit', fontWeight: 800, fontSize: pt(260), fill: '#FFD43B', strokes: [{ color: '#102A43', width: 30 }, { color: '#FFFFFF', width: 14 }], shadow: { color: 'rgba(0,0,0,0.5)', blur: 20, offsetX: 8, offsetY: 10 } }),
        text('สูงสุด 50%', 150, 520, 1500, 260, { fontFamily: 'Kanit', fontWeight: 700, fontSize: pt(220), fill: '#FFFFFF' }),
        photoSlot(1650, 250, 600, 700, 'รูปสินค้า'),
        text('ตั้งแต่วันนี้ – 31 ธันวาคม', 150, 880, 1500, 140, { fontFamily: 'Prompt', fontSize: pt(90), fill: '#FFFFFF', fontWeight: 500 }),
      ]);
    },
  },
  {
    id: 'restaurant-menu',
    category: 'restaurant',
    name: 'ป้ายร้านอาหาร 200×80',
    description: 'ป้ายหน้าร้าน ชื่อร้าน + เมนูเด่น + เบอร์โทร',
    build: () => {
      const W = 2000, H = 800;
      return doc('ป้ายร้านอาหาร', W, H, 100, '#FAF9F6', [
        rect(0, 0, 760, H, { name: 'พื้นซ้าย', fill: '#B23A2B' }),
        photoSlot(80, 80, 600, 640, 'รูปอาหาร'),
        text('ครัวคุณนัฐ', 820, 80, 1100, 240, { fontFamily: 'Charm', fontWeight: 700, fontSize: pt(200), fill: '#B23A2B' }),
        text('ข้าวมันไก่ • ก๋วยเตี๋ยว • อาหารตามสั่ง', 820, 360, 1100, 120, { fontFamily: 'Prompt', fontSize: pt(70), fontWeight: 500 }),
        rect(820, 540, 1100, 4, { name: 'เส้นคั่น', fill: '#102A43' }),
        text('โทร 08x-xxx-xxxx', 820, 590, 1100, 120, { fontFamily: 'Kanit', fontSize: pt(80), fontWeight: 600, fill: '#B23A2B' }),
      ]);
    },
  },
  {
    id: 'pr-event',
    category: 'pr',
    name: 'ป้ายประชาสัมพันธ์กิจกรรม A3',
    description: 'โปสเตอร์ประชาสัมพันธ์แนวตั้ง',
    build: () => {
      const W = 297, H = 420;
      return doc('ประชาสัมพันธ์', W, H, 300, '#FFFFFF', [
        rect(0, 0, W, 150, { name: 'หัวสี', fill: '#3F82C4' }),
        photoSlot(20, 160, 257, 140, 'รูปกิจกรรม'),
        text('ขอเชิญร่วมกิจกรรม', 15, 30, 267, 40, { fontFamily: 'Kanit', fontWeight: 700, fontSize: 60, fill: '#FFFFFF' }),
        text('ชื่อกิจกรรม', 15, 85, 267, 40, { fontFamily: 'Prompt', fontWeight: 600, fontSize: 48, fill: '#FFFFFF' }),
        text('วันที่ ... เวลา ...\nสถานที่ ...', 15, 315, 267, 60, { fontSize: 28, fontWeight: 500, lineHeight: 1.4 }),
        text('สอบถามเพิ่มเติม โทร ...', 15, 385, 267, 20, { fontSize: 18, fontWeight: 400, fill: '#3F82C4' }),
      ]);
    },
  },
  {
    id: 'gov-official',
    category: 'government',
    name: 'ป้ายราชการ 300×120',
    description: 'ป้ายหน่วยงานราชการ โทนเป็นทางการ พื้นขาวขอบน้ำเงิน',
    build: () => {
      const W = 3000, H = 1200;
      return doc('ป้ายราชการ', W, H, 100, '#FFFFFF', [
        rect(30, 30, W - 60, H - 60, { name: 'กรอบ', fill: null, stroke: '#102A43', strokeWidth: 25, role: 'frame' }),
        rect(70, 70, W - 140, H - 140, { name: 'กรอบใน', fill: null, stroke: '#C9A227', strokeWidth: 8, role: 'frame' }),
        photoSlot(150, 250, 600, 600, 'ตราหน่วยงาน', true),
        text('สำนักงานตัวอย่าง', 850, 280, 2000, 260, { fontFamily: 'Sarabun', fontWeight: 700, fontSize: pt(200) }),
        text('กระทรวง ...', 850, 600, 2000, 160, { fontFamily: 'Sarabun', fontWeight: 600, fontSize: pt(110), fill: '#3F82C4' }),
      ]);
    },
  },
  {
    id: 'infographic-steps',
    category: 'infographic',
    name: 'อินโฟกราฟิก 4 ขั้นตอน A2',
    description: 'อินโฟกราฟิกแนวตั้ง แบ่ง 4 ขั้นตอน',
    build: () => {
      const W = 420, H = 594;
      const steps = ['ขั้นตอนที่ 1', 'ขั้นตอนที่ 2', 'ขั้นตอนที่ 3', 'ขั้นตอนที่ 4'];
      const items: Layer[] = [
        text('หัวข้ออินโฟกราฟิก', 20, 25, 380, 50, { fontFamily: 'Kanit', fontWeight: 700, fontSize: 80, fill: '#102A43' }),
        text('คำอธิบายสั้น ๆ', 20, 85, 380, 25, { fontSize: 36, fontWeight: 400, fill: '#3F82C4' }),
      ];
      steps.forEach((s, i) => {
        const y = 140 + i * 108;
        items.push(ellipse(30, y, 80, 80, { name: `วงกลม ${i + 1}`, fill: i % 2 ? '#3F82C4' : '#102A43' }));
        items.push(text(String(i + 1), 30, y + 15, 80, 50, { fontFamily: 'Kanit', fontWeight: 700, fontSize: 110, fill: '#FFFFFF' }));
        items.push(text(s, 130, y + 5, 270, 30, { textAlign: 'left', fontFamily: 'Prompt', fontWeight: 600, fontSize: 48 }));
        items.push(text('รายละเอียดขั้นตอน', 130, y + 45, 270, 25, { textAlign: 'left', fontSize: 30, fontWeight: 400 }));
      });
      return doc('อินโฟกราฟิก', W, H, 200, '#FAF9F6', items);
    },
  },
  {
    id: 'sticker-round',
    category: 'sticker',
    name: 'สติ๊กเกอร์วงกลม 10×10 ซม.',
    description: 'สติ๊กเกอร์โลโก้ร้าน ติดบรรจุภัณฑ์',
    build: () => {
      const W = 100, H = 100;
      return doc('สติ๊กเกอร์', W, H, 300, null, [
        ellipse(0, 0, 100, 100, { name: 'พื้นวงกลม', fill: '#102A43' }),
        ellipse(5, 5, 90, 90, { name: 'ขอบใน', fill: null, stroke: '#FFFFFF', strokeWidth: 1.2 }),
        photoSlot(32, 18, 36, 36, 'โลโก้', true),
        text('ชื่อร้าน', 10, 58, 80, 14, { fontFamily: 'Kanit', fontWeight: 700, fontSize: 30, fill: '#FFFFFF' }),
        text('สินค้าคุณภาพ', 10, 74, 80, 8, { fontSize: 14, fontWeight: 400, fill: '#BCCCDC' }),
      ], 2);
    },
  },
  {
    id: 'memorial-portrait',
    category: 'memorial',
    name: 'รูปหน้าศพ 20×30 นิ้ว (Film-AI-Studio)',
    description: 'กรอบรูปหน้าศพ ใช้รูปจริงต้นฉบับ ไม่สร้างใบหน้าใหม่',
    build: () => {
      const W = 20 * MM_PER_INCH, H = 30 * MM_PER_INCH;
      const slot = photoSlot(40, 40, W - 80, H - 240, 'รูปผู้วายชนม์ (รูปจริง)');
      return doc('รูปหน้าศพ', W, H, 200, grad('#1A1A1A', '#3A3A3A'), [
        slot,
        rect(25, 25, W - 50, H - 205, { name: 'กรอบรูป', fill: null, stroke: '#C9A227', strokeWidth: 6, role: 'frame' }),
        text('คุณ ชื่อ นามสกุล', 20, H - 175, W - 40, 60, { fontFamily: 'Sarabun', fontWeight: 700, fontSize: 110, fill: '#FFFFFF' }),
        text('เกิด ... ถึงแก่กรรม ...', 20, H - 100, W - 40, 40, { fontSize: 60, fontWeight: 400, fill: '#D9D9D9' }),
      ]);
    },
  },
  {
    id: 'wreath-ribbon',
    category: 'wreath',
    name: 'ป้ายพวงหรีด 60×20 ซม.',
    description: 'ป้ายชื่อผู้มอบพวงหรีด',
    build: () => {
      const W = 600, H = 200;
      return doc('ป้ายพวงหรีด', W, H, 200, '#FFFFFF', [
        rect(8, 8, W - 16, H - 16, { name: 'กรอบ', fill: null, stroke: '#102A43', strokeWidth: 3, role: 'frame' }),
        text('ด้วยความอาลัยยิ่ง', 20, 25, W - 40, 40, { fontFamily: 'Sarabun', fontWeight: 500, fontSize: 70, fill: '#4A4A4A' }),
        text('ชื่อผู้มอบ / บริษัท', 20, 80, W - 40, 70, { fontFamily: 'Sarabun', fontWeight: 700, fontSize: 130 }),
      ], 2);
    },
  },
  {
    id: 'ceremony-backdrop',
    category: 'ceremony',
    name: 'ป้ายงานพิธี/ฉากหลังเวที 500×300',
    description: 'ฉากหลังเวทีงานพิธี งานบวช งานแต่ง งานมงคล',
    build: () => {
      const W = 5000, H = 3000;
      return doc('ป้ายงานพิธี', W, H, 72, grad('#7A0C0C', '#C0392B'), [
        rect(0, H - 400, W, 400, { name: 'แถบทอง', fill: grad('#C9A227', '#F1D57A', 0) }),
        text('งานมงคลสมรส', 300, 600, W - 600, 700, { fontFamily: 'Charm', fontWeight: 700, fontSize: pt(600), fill: '#F1D57A', strokes: [{ color: '#5A0A0A', width: 40 }], shadow: { color: 'rgba(0,0,0,0.5)', blur: 60, offsetX: 20, offsetY: 30 } }),
        text('ชื่อ ❤ ชื่อ', 300, 1400, W - 600, 500, { fontFamily: 'Prompt', fontWeight: 600, fontSize: pt(380), fill: '#FFFFFF' }),
        text('วันที่ ... ณ ...', 300, 2050, W - 600, 300, { fontFamily: 'Prompt', fontWeight: 400, fontSize: pt(200), fill: '#FFFFFF' }),
      ]);
    },
  },
  {
    id: 'businesscard-basic',
    category: 'businesscard',
    name: 'นามบัตร 9×5.5 ซม.',
    description: 'นามบัตรแนวนอน โทนแบรนด์ NATTA',
    build: () => {
      const W = 90, H = 55;
      return doc('นามบัตร', W, H, 300, '#FFFFFF', [
        rect(0, 0, 28, H, { name: 'แถบสี', fill: '#102A43' }),
        photoSlot(4, 17, 20, 20, 'โลโก้', true),
        text('ชื่อ นามสกุล', 32, 10, 54, 9, { textAlign: 'left', fontFamily: 'Kanit', fontWeight: 600, fontSize: 18 }),
        text('ตำแหน่ง', 32, 21, 54, 6, { textAlign: 'left', fontSize: 10, fontWeight: 400, fill: '#3F82C4' }),
        text('โทร 08x-xxx-xxxx\nอีเมล name@example.com\nที่อยู่ ...', 32, 31, 54, 18, { textAlign: 'left', fontSize: 8, fontWeight: 400, lineHeight: 1.35 }),
      ], 2);
    },
  },
];

export function getTemplate(id: string): TemplateDef | undefined {
  return BUILTIN_TEMPLATES.find((t) => t.id === id);
}
