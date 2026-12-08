/**
 * แต่งภาพบุคคลด้วย AI (ใช้ Image Provider ของร้าน: OpenAI/Gemini) — กฎของร้าน: ไม่สร้างใบหน้าคนจริงใหม่
 *
 * - เปลี่ยนชุด/สวมครุย: AI วาดเฉพาะส่วนลำตัวใต้คอ แล้วเซิร์ฟเวอร์วางพิกเซลต้นฉบับของศีรษะ (หน้า ผม คอ) ทับกลับ 100%
 * - ลงสีภาพขาวดำ: ใช้เฉพาะ "สี" (Cb/Cr) จากผล AI ส่วนความสว่าง (รายละเอียดใบหน้าทั้งหมด) มาจากภาพเดิม
 * - ตัดสิ่งของ/สินค้า: AI แค่เปลี่ยนฉากเป็นสีพื้นเรียบ แล้วระบบคำนวณขอบเขต (alpha) ไปใช้กับพิกเซลต้นฉบับ
 * ทุกงานส่งรูปลูกค้าให้ AI จึงต้องให้ผู้ใช้ยืนยันก่อนทุกครั้ง (sendPhotosToAi)
 */
import { OUTFIT_TEMPLATES } from './photolab-outfits';

export type PortraitAiTask = 'outfit' | 'colorize' | 'cutout';

export const PORTRAIT_AI_TASKS: Array<{ id: PortraitAiTask; label: string; note: string }> = [
  { id: 'outfit', label: 'เปลี่ยนชุดด้วย AI', note: 'AI วาดชุดใหม่เฉพาะลำตัวใต้คอ — ศีรษะ ใบหน้า และผมเป็นพิกเซลเดิม 100%' },
  { id: 'colorize', label: 'ลงสีภาพขาวดำด้วย AI', note: 'ใช้เฉพาะสีจาก AI — ความสว่างและรายละเอียดทั้งหมดมาจากภาพเดิม' },
  { id: 'cutout', label: 'ตัดสิ่งของ/สินค้าด้วย AI', note: 'AI หาขอบวัตถุ แล้วตัดจากพิกเซลต้นฉบับ (ไม่วาดวัตถุใหม่)' },
];

/** ชุดที่ใช้กับ AI ได้ (ตัด "คงชุดเดิม" ออก) */
export function portraitAiOutfits() {
  return OUTFIT_TEMPLATES.filter((o) => o.id !== 'keep');
}

const RULES =
  'Keep the same person, the same pose, the same camera angle, the same framing and the same background. ' +
  'Do NOT change the face, head, hair, skin tone, neck or expression in any way. ' +
  'Do not add any text, letters, numbers, logos, emblems, badges, name tags or insignia.';

/** คำสั่งเปลี่ยนชุด (brief เป็นภาษาไทยจากคลังชุด + คำสั่งเพิ่มเติมของผู้ใช้) */
export function portraitOutfitPrompt(opts: { outfitId?: string; extra?: string; hasReference?: boolean }): string {
  const t = OUTFIT_TEMPLATES.find((o) => o.id === opts.outfitId);
  const what = [t ? `${t.label}: ${t.brief}` : '', (opts.extra ?? '').trim()].filter(Boolean).join(' — ').slice(0, 800);
  if (!what && !opts.hasReference) throw new Error('กรุณาเลือกชุดหรือพิมพ์รายละเอียดชุด');
  const ref = opts.hasReference
    ? 'The FIRST image is the customer photo to edit. The SECOND image is the shop outfit to dress the person in: copy its garment design, colour and details faithfully onto the person, fitted naturally to their shoulders and body. '
    : '';
  return (
    `${ref}Change ONLY the clothing of the person in the photo` +
    (what ? ` to: ${what}.` : '.') +
    ' The new clothing must fit naturally with realistic fabric, folds, lighting and shadows that match the photo. ' +
    RULES
  );
}

export const PORTRAIT_COLORIZE_PROMPT =
  'Colorize this black-and-white or faded photo with natural, realistic colours: natural skin tones, realistic clothing and background colours, soft studio lighting. ' +
  'Keep every detail, shape and position exactly the same as the original photo. ' +
  RULES;

/** สีพื้นที่ใช้แทนฉาก (เลือกสีที่ต่างจากวัตถุมากที่สุด) */
export const KEY_COLORS = [
  { name: 'green', hex: '#00FF00', rgb: [0, 255, 0] as const },
  { name: 'magenta', hex: '#FF00FF', rgb: [255, 0, 255] as const },
  { name: 'blue', hex: '#0000FF', rgb: [0, 0, 255] as const },
];
export type KeyColor = (typeof KEY_COLORS)[number];

export function portraitCutoutPrompt(key: KeyColor, subject = ''): string {
  const what = subject.trim() ? `the ${subject.trim().slice(0, 200)}` : 'the main object or product';
  return (
    `Replace the ENTIRE background around ${what} with one flat, solid, pure ${key.name} colour (${key.hex}), with no gradient, no shadow, no reflection and no texture. ` +
    `Keep ${what} exactly unchanged: same shape, size, position, colours and details. Do not add or remove anything else. No text.`
  );
}

/** ระยะสีแบบง่าย (0–441) */
export function colorDistance(r: number, g: number, b: number, key: readonly [number, number, number]): number {
  return Math.hypot(r - key[0], g - key[1], b - key[2]);
}

/**
 * เลือกสีพื้นที่ใกล้สีในภาพน้อยที่สุด (นับพิกเซลที่ใกล้แต่ละสีพื้น)
 * rgb = พิกเซล 3 ช่อง (สุ่มตัวอย่างทุก step พิกเซล)
 */
export function pickKeyColor(rgb: ArrayLike<number>, step = 7): KeyColor {
  const near = KEY_COLORS.map(() => 0);
  const n = Math.floor(rgb.length / 3);
  for (let i = 0; i < n; i += step) {
    const r = rgb[i * 3]!;
    const g = rgb[i * 3 + 1]!;
    const b = rgb[i * 3 + 2]!;
    KEY_COLORS.forEach((k, j) => {
      if (colorDistance(r, g, b, k.rgb) < 170) near[j]!++;
    });
  }
  let best = 0;
  for (let j = 1; j < near.length; j++) if (near[j]! < near[best]!) best = j;
  return KEY_COLORS[best]!;
}

/** ความทึบ (0–255) ของพิกเซลผล AI เทียบกับสีพื้น: ใกล้สีพื้น = โปร่ง, ห่าง = ทึบ (ไล่ระดับนุ่ม ๆ ที่ขอบ) */
export function keyAlpha(r: number, g: number, b: number, key: readonly [number, number, number], lo = 70, hi = 150): number {
  const d = colorDistance(r, g, b, key);
  if (d <= lo) return 0;
  if (d >= hi) return 255;
  return Math.round(((d - lo) / (hi - lo)) * 255);
}

export interface HeadBox {
  /** แถวยอดศีรษะ (พิกเซลของ mask) */
  crown: number;
  /** แถวคาง (ประมาณ) */
  chin: number;
  /** กึ่งกลางศีรษะแนวนอน */
  cx: number;
  /** ความกว้างศีรษะ */
  width: number;
  /** ความสูงศีรษะ (ยอดศีรษะ–คาง) */
  height: number;
}

/**
 * ประมาณตำแหน่งศีรษะจาก alpha mask ของคน (ใช้หลักเดียวกับจัดรูปติดบัตร)
 * เป็นการประมาณจากรูปร่าง ไม่ใช่ระบบจดจำใบหน้า — คืน null ถ้าหาไม่เจอ
 */
export function estimateHeadBox(mask: ArrayLike<number>, width: number, height: number): HeadBox | null {
  const minRun = Math.max(2, Math.round(width * 0.01));
  const row = (y: number) => {
    let n = 0;
    let sx = 0;
    let left = -1;
    let right = -1;
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x]! >= 128) {
        n++;
        sx += x;
        if (left < 0) left = x;
        right = x;
      }
    }
    return { n, cx: n ? sx / n : 0, w: n ? right - left + 1 : 0 };
  };
  let crown = -1;
  for (let y = 0; y < height; y++) {
    if (row(y).n >= minRun) {
      crown = y;
      break;
    }
  }
  if (crown < 0) return null;
  let headW = 0;
  let cxSum = 0;
  let cxN = 0;
  for (let y = crown; y < height; y++) {
    const r = row(y);
    if (r.n) {
      cxSum += r.cx;
      cxN++;
    }
    if (r.w > 0 && y - crown >= 0.6 * r.w) {
      headW = r.w;
      break;
    }
  }
  if (!headW || !cxN) return null;
  const headH = 1.35 * headW;
  return { crown, chin: Math.min(height - 1, Math.round(crown + headH)), cx: cxSum / cxN, width: headW, height: headH };
}

/**
 * แนวที่ใช้แบ่ง "ส่วนที่ต้องคงเดิม" (ศีรษะ + คอ) กับ "ส่วนที่ AI เปลี่ยนชุดได้"
 * neck = ใต้คางลงมา 22% ของความสูงศีรษะ, feather = ช่วงไล่ผสมนุ่ม ๆ
 * แถวที่อยู่เหนือ neck − feather คงพิกเซลเดิม 100% เสมอ (ใบหน้าอยู่เหนือคาง จึงไม่ถูกแตะ)
 */
export function outfitProtectLine(head: HeadBox, imageHeight: number): { neck: number; feather: number } {
  const feather = Math.max(4, Math.round(head.height * 0.12));
  const neck = Math.min(imageHeight, Math.round(head.chin + head.height * 0.22));
  return { neck, feather };
}

/** น้ำหนักการคงพิกเซลเดิมของแถว y (255 = เดิม 100%, 0 = ใช้ผล AI) */
export function protectWeight(y: number, line: { neck: number; feather: number }): number {
  const start = line.neck - line.feather;
  if (y <= start) return 255;
  if (y >= line.neck) return 0;
  return Math.round(255 * (1 - (y - start) / line.feather));
}
