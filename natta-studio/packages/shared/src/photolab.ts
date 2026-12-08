/**
 * PHOTO LAB — แต่งภาพบุคคลสำหรับร้านถ่ายรูป/ร้านพิมพ์
 *
 * หลักการ (ตามกฎของโปรเจกต์):
 * - ทำในเครื่องได้จริง: ตัดฉากหลัง (AI ในเครื่อง) + เปลี่ยนฉาก, จัดองค์ประกอบจากรูปร่างศีรษะ, ซ่อมภาพ (ลดนอยส์ คม รอยขีดข่วน สีซีด แสง),
 *   ปรับแสงทั้งภาพ, ขนาดงานพิมพ์ + DPI, กรอบ/ดอกไม้/ข้อความจริง, ชุดที่ร้านอัปโหลด (วางทับ), ส่งออก JPG/PNG/PDF
 * - ต้องใช้ AI สร้างภาพ (ทำในเครื่องไม่ได้): ผิว/สิว/แต่งหน้า/ทรงผม/อมยิ้ม/ท่าทาง/เปลี่ยนเป็นชุดจากคลังภาพประกอบ/ลงสีภาพขาวดำ
 *   → รวมเป็น "บรีฟ AI" ให้ใช้กับ ChatGPT (ผู้ใช้แนบภาพเอง) — ระบบไม่อ้างว่าทำสำเร็จ
 * - บรีฟไม่มีชื่อลูกค้า: ชื่อ/ข้อความบนกรอบใส่เป็นตัวอักษรจริงในเครื่องเท่านั้น
 */
import { z } from 'zod';
import { createEmptyDocument, newId, type DesignDocument, type Fill, type ImageLayer, type Layer, type TextLayer } from './document';
import { BACKGROUND_PRESETS, FRAME_PRESETS, buildFrame } from './libraries';
import { isDarkFill } from './portrait';
import { OUTFIT_TEMPLATES } from './photolab-outfits';
import type { ImageProcessOp } from './api';

// ───────────────────────────── ความสามารถ ─────────────────────────────

/** local = ทำในเครื่องได้จริง · ai = ต้องใช้ AI สร้างภาพ (ใส่ในบรีฟ) · rule = กฎที่บังคับใช้เสมอ */
export type Capability = 'local' | 'ai' | 'rule';

export interface LabOption {
  id: string;
  label: string;
  how: Capability;
  /** ข้อความในบรีฟ AI */
  brief: string;
  note?: string;
}

export const FACE_OPTIONS: LabOption[] = [
  { id: 'lockFace', label: 'ล็อกเอกลักษณ์ใบหน้าเดิม', how: 'rule', brief: 'รักษาเอกลักษณ์ใบหน้าเดิม 100%: รูปหน้า ตา คิ้ว จมูก ปาก หู ไฝ และสีผิวต้องเหมือนต้นฉบับ ห้ามสร้างใบหน้าใหม่', note: 'บังคับใช้เสมอ ปิดไม่ได้' },
  { id: 'smoothSkin', label: 'ปรับผิวเนียนใสธรรมชาติ', how: 'local', brief: 'ปรับผิวให้เนียนใสแบบธรรมชาติ ยังเห็นรูขุมขนและรายละเอียดผิว ไม่เนียนจนเหมือนพลาสติก', note: 'ในเครื่อง: ฟิลเตอร์ผิวเนียนเฉพาะโทนผิว (ไม่ใช้ AI ไม่สร้างหน้าใหม่) · ลบสิว/แต่งหน้าต้องใช้บรีฟ AI' },
  { id: 'blemish', label: 'ลบสิวและรอยดำ', how: 'ai', brief: 'ลบสิว รอยดำ และรอยแผลชั่วคราว (คงไฝและลักษณะถาวรของใบหน้า)' },
  { id: 'faceLight', label: 'ปรับแสงบนใบหน้า', how: 'local', brief: 'ปรับแสงบนใบหน้าให้สว่างสม่ำเสมอ ลดเงาใต้ตาและเงาแข็ง', note: 'ในเครื่อง: ปรับความสว่าง/คอนทราสต์ทั้งภาพ · แสงเฉพาะหน้าต้องใช้ AI' },
  { id: 'makeup', label: 'แต่งหน้าเล็กน้อย', how: 'ai', brief: 'แต่งหน้าเล็กน้อยแบบธรรมชาติ โทนสุภาพ' },
  { id: 'brows', label: 'เพิ่มคิ้วและขนตา', how: 'ai', brief: 'เติมคิ้วให้เต็มและขนตาให้ชัดขึ้นเล็กน้อย คงทรงคิ้วเดิม' },
  { id: 'beard', label: 'ลบหนวดเครา', how: 'ai', brief: 'ลบหนวดเคราและตอหนวดให้สะอาดเรียบร้อย' },
  { id: 'flyaway', label: 'เก็บผมส่วนเกิน', how: 'ai', brief: 'เก็บเส้นผมชี้ฟูและผมส่วนเกินรอบศีรษะให้เรียบร้อย' },
  { id: 'hairShort', label: 'ผมรองทรง', how: 'ai', brief: 'จัดทรงผมเป็นรองทรงสุภาพเรียบร้อย' },
  { id: 'hairTied', label: 'รวบผม', how: 'ai', brief: 'รวบผมไปด้านหลังให้เรียบร้อย ไม่ปิดใบหน้าและใบหู' },
  { id: 'forehead', label: 'เปิดหน้าผาก', how: 'ai', brief: 'จัดผมให้เปิดหน้าผาก เห็นคิ้วทั้งสองข้างชัดเจน' },
  { id: 'smile', label: 'อมยิ้มเล็กน้อย', how: 'ai', brief: 'ปรับสีหน้าให้อมยิ้มเล็กน้อยอย่างเป็นธรรมชาติ โดยไม่เปลี่ยนเอกลักษณ์ใบหน้า', note: 'รูปติดบัตร/พาสปอร์ตบางหน่วยงานไม่อนุญาตให้ยิ้ม' },
];

export const POSE_OPTIONS: LabOption[] = [
  { id: 'front', label: 'หน้าตรง', how: 'ai', brief: 'ใบหน้าหันตรงเข้ากล้อง' },
  { id: 'neck', label: 'คอตรง', how: 'ai', brief: 'คอตั้งตรง ไม่เอียง' },
  { id: 'body', label: 'ตัวตรง', how: 'ai', brief: 'ลำตัวตั้งตรงหันเข้ากล้อง' },
  { id: 'shoulders', label: 'ไหล่สมดุล', how: 'ai', brief: 'ไหล่ทั้งสองข้างอยู่ระดับเดียวกัน' },
  { id: 'half', label: 'ครึ่งตัว', how: 'local', brief: 'จัดภาพแบบครึ่งตัว (ศีรษะถึงกลางลำตัว)', note: 'ในเครื่อง: ครอปจากรูปร่างศีรษะ (ต้องตัดฉากหลัง)' },
  { id: 'full', label: 'เต็มตัว', how: 'local', brief: 'จัดภาพให้เห็นเต็มตัว', note: 'ในเครื่อง: ย่อให้เห็นทั้งคน (ภาพต้นฉบับต้องถ่ายเต็มตัว)' },
  { id: 'keep', label: 'คงท่าทางเดิม', how: 'local', brief: 'คงท่าทางและมุมกล้องเดิม' },
  { id: 'auto', label: 'จัดองค์ประกอบอัตโนมัติ', how: 'local', brief: 'จัดองค์ประกอบตามมาตรฐานรูปถ่ายประเภทนี้', note: 'ในเครื่อง: หาตำแหน่งศีรษะจากรูปร่างคน (ไม่ใช่ระบบตรวจจับใบหน้า)' },
];
export const POSE_FRAMING = ['half', 'full', 'keep', 'auto'] as const;
export type PoseFraming = (typeof POSE_FRAMING)[number];

export const RESTORE_OPTIONS: LabOption[] = [
  { id: 'denoise', label: 'ลด Noise', how: 'local', brief: 'ลดนอยส์และเกรนโดยคงรายละเอียด' },
  { id: 'sharpen', label: 'เพิ่มความคมชัด', how: 'local', brief: 'เพิ่มความคมชัดอย่างพอดี ไม่มีขอบขาว' },
  { id: 'scratches', label: 'ลบรอยขีดข่วน', how: 'local', brief: 'ลบรอยขีดข่วน ฝุ่น และจุดด่าง' },
  { id: 'faded', label: 'ปรับสีซีดจาง', how: 'local', brief: 'แก้สีซีดจางและสีเพี้ยนให้เป็นธรรมชาติ' },
  { id: 'colorize', label: 'ปรับภาพขาวดำเป็นภาพสี', how: 'ai', brief: 'ลงสีภาพขาวดำให้สมจริงตามยุคสมัย สีผิวเป็นธรรมชาติ' },
  { id: 'levels', label: 'ปรับแสงและคอนทราสต์', how: 'local', brief: 'ปรับแสงและคอนทราสต์ให้สมดุล' },
  { id: 'keepFace', label: 'โหมดรักษาใบหน้าต้นฉบับ', how: 'rule', brief: 'ห้ามสร้างใบหน้าใหม่หรือเติมรายละเอียดใบหน้าที่ไม่มีในต้นฉบับ ซ่อมเฉพาะความเสียหาย', note: 'ในเครื่องไม่มีการสร้างใบหน้าใหม่อยู่แล้ว' },
];

// ───────────────────────────── ฉากหลัง ─────────────────────────────

export type BackgroundMode = 'keep' | 'solid' | 'studio' | 'gradient' | 'transparent' | 'custom';
export const BACKGROUND_MODES: Array<{ id: BackgroundMode; label: string }> = [
  { id: 'keep', label: 'คงเดิม' },
  { id: 'solid', label: 'สีพื้น' },
  { id: 'studio', label: 'ฉากสตูดิโอ' },
  { id: 'gradient', label: 'ไล่เฉดสี' },
  { id: 'transparent', label: 'พื้นหลังโปร่งใส' },
  { id: 'custom', label: 'อัปโหลดฉากหลังเอง' },
];
export const BACKGROUND_SWATCHES: Array<{ id: string; label: string; color: string }> = [
  { id: 'id-blue', label: 'ฟ้าติดบัตร', color: '#3D7DCA' },
  { id: 'navy', label: 'น้ำเงิน', color: '#1F3C88' },
  { id: 'white', label: 'ขาว', color: '#FFFFFF' },
  { id: 'grey', label: 'เทา', color: '#D3D7DC' },
  { id: 'red', label: 'แดง', color: '#C62828' },
];
export const STUDIO_BACKGROUNDS = BACKGROUND_PRESETS.filter((b) => typeof b.fill !== 'string' && b.fill.type === 'radial');
export const GRADIENT_BACKGROUNDS = BACKGROUND_PRESETS.filter((b) => typeof b.fill !== 'string' && b.fill.type === 'linear');

// ───────────────────────────── ขนาดงานพิมพ์ ─────────────────────────────

export interface LabSize {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
}
const inch = (id: string, label: string, w: number, h: number): LabSize => ({ id, label, widthMm: Math.round(w * 254) / 10, heightMm: Math.round(h * 254) / 10 });
export const LAB_SIZES: LabSize[] = [
  { id: '1in', label: '1 นิ้ว', widthMm: 25, heightMm: 30 },
  { id: '1.5in', label: '1.5 นิ้ว', widthMm: 30, heightMm: 40 },
  { id: '2in', label: '2 นิ้ว', widthMm: 40, heightMm: 50 },
  inch('2x2', '2 × 2 นิ้ว', 2, 2),
  inch('4x6', '4 × 6 นิ้ว', 4, 6),
  inch('5x7', '5 × 7 นิ้ว', 5, 7),
  inch('8x10', '8 × 10 นิ้ว', 8, 10),
  inch('8x12', '8 × 12 นิ้ว', 8, 12),
  inch('10x15', '10 × 15 นิ้ว', 10, 15),
  inch('12x18', '12 × 18 นิ้ว', 12, 18),
  inch('16x24', '16 × 24 นิ้ว', 16, 24),
  { id: 'a4', label: 'A4', widthMm: 210, heightMm: 297 },
  { id: 'a3', label: 'A3', widthMm: 297, heightMm: 420 },
];
export const LAB_DEFAULT_DPI = 300;

/** จำนวนพิกเซลของขนาดงานที่ DPI นี้ */
export function labPx(mm: number, dpi: number): number {
  return Math.max(1, Math.round((mm / 25.4) * dpi));
}

// ───────────────────────────── งานด่วน ─────────────────────────────

export type LabTaskId = 'idcard' | 'job' | 'student' | 'official' | 'graduation' | 'memorial' | 'restore' | 'portrait';

export interface LabTask {
  id: LabTaskId;
  label: string;
  hint: string;
  /** สร้างการตั้งค่าเริ่มต้นของงานนี้ */
  apply: (s: PhotoLabSettings) => PhotoLabSettings;
  outfitCategory?: string;
}

const ID_FACE = ['lockFace', 'faceLight', 'flyaway', 'forehead'];
const ID_POSE = ['front', 'neck', 'body', 'shoulders', 'auto'];

type TaskPatch = Omit<Partial<PhotoLabSettings>, 'background' | 'frame' | 'size'> & {
  background?: Partial<PhotoLabSettings['background']>;
  frame?: Partial<PhotoLabSettings['frame']>;
  size?: PhotoLabSettings['size'];
};
function withTask(s: PhotoLabSettings, patch: TaskPatch): PhotoLabSettings {
  return { ...s, ...patch, background: { ...s.background, ...(patch.background ?? {}) }, frame: { ...s.frame, ...(patch.frame ?? {}) }, size: { ...s.size, ...(patch.size ?? {}) } };
}
const size = (id: string) => {
  const z = LAB_SIZES.find((x) => x.id === id)!;
  return { id: z.id, widthMm: z.widthMm, heightMm: z.heightMm };
};

export const LAB_TASKS: LabTask[] = [
  { id: 'idcard', label: 'รูปติดบัตร', hint: '1 นิ้ว ฉากฟ้า หน้าตรง', apply: (s) => withTask(s, { task: 'idcard', background: { mode: 'solid', color: '#3D7DCA' }, face: ID_FACE, pose: ID_POSE, restore: [], size: size('1in'), frame: { frameId: null, flowers: false, lines: [] } }) },
  { id: 'job', label: 'รูปสมัครงาน', hint: '1.5 นิ้ว ชุดสุภาพ', outfitCategory: 'suit', apply: (s) => withTask(s, { task: 'job', background: { mode: 'solid', color: '#3D7DCA' }, face: [...ID_FACE, 'smoothSkin', 'blemish'], pose: ID_POSE, restore: [], size: size('1.5in'), frame: { frameId: null, flowers: false, lines: [] } }) },
  { id: 'student', label: 'รูปนักเรียน', hint: '1.5 นิ้ว ชุดนักเรียน', outfitCategory: 'student', apply: (s) => withTask(s, { task: 'student', background: { mode: 'solid', color: '#3D7DCA' }, face: ['lockFace', 'faceLight', 'flyaway', 'hairShort', 'forehead'], pose: ID_POSE, restore: [], size: size('1.5in'), frame: { frameId: null, flowers: false, lines: [] } }) },
  { id: 'official', label: 'รูปข้าราชการ', hint: '2 นิ้ว ชุดข้าราชการ', outfitCategory: 'civil', apply: (s) => withTask(s, { task: 'official', background: { mode: 'solid', color: '#3D7DCA' }, face: [...ID_FACE, 'beard'], pose: ID_POSE, restore: [], size: size('2in'), frame: { frameId: null, flowers: false, lines: [] } }) },
  { id: 'graduation', label: 'รูปรับปริญญา', hint: '8 × 10 ครุย กรอบทอง', outfitCategory: 'gown', apply: (s) => withTask(s, { task: 'graduation', background: { mode: 'studio', studioId: 'studio-blue' }, face: ['lockFace', 'smoothSkin', 'blemish', 'faceLight', 'makeup'], pose: ['front', 'shoulders', 'half'], restore: [], size: size('8x10'), frame: { frameId: 'graduation-navy-gold', flowers: false } }) },
  { id: 'memorial', label: 'รูปหน้าศพ', hint: '12 × 18 กรอบไว้อาลัย', outfitCategory: 'white', apply: (s) => withTask(s, { task: 'memorial', background: { mode: 'studio', studioId: 'memorial-soft-grey' }, face: ['lockFace', 'faceLight'], pose: ['front', 'shoulders', 'half'], restore: ['denoise', 'levels', 'keepFace'], size: size('12x18'), frame: { frameId: 'memorial-black-ribbon', flowers: true } }) },
  { id: 'restore', label: 'ซ่อมภาพเก่า', hint: 'ลบรอย แก้สีซีด', apply: (s) => withTask(s, { task: 'restore', background: { mode: 'keep' }, face: ['lockFace'], pose: ['keep'], restore: ['denoise', 'scratches', 'faded', 'levels', 'sharpen', 'keepFace'], size: size('4x6'), frame: { frameId: null, flowers: false, lines: [] } }) },
  { id: 'portrait', label: 'แต่งภาพบุคคลทั่วไป', hint: '4 × 6 ผิวเนียน แสงสวย', apply: (s) => withTask(s, { task: 'portrait', background: { mode: 'keep' }, face: ['lockFace', 'smoothSkin', 'blemish', 'faceLight'], pose: ['keep'], restore: [], size: size('4x6'), frame: { frameId: null, flowers: false, lines: [] } }) },
];

// ───────────────────────────── การตั้งค่า (บันทึกอัตโนมัติ) ─────────────────────────────

export const PhotoLabSettingsSchema = z.object({
  task: z.enum(['idcard', 'job', 'student', 'official', 'graduation', 'memorial', 'restore', 'portrait']).nullable(),
  background: z.object({
    mode: z.enum(['keep', 'solid', 'studio', 'gradient', 'transparent', 'custom']),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    studioId: z.string(),
    gradientId: z.string(),
    customAssetId: z.string().nullable(),
  }),
  face: z.array(z.string()),
  outfit: z.string(),
  pose: z.array(z.string()),
  restore: z.array(z.string()),
  frame: z.object({
    frameId: z.string().nullable(),
    customFrameAssetId: z.string().nullable(),
    flowers: z.boolean(),
    lines: z.array(z.string().max(120)).max(4),
    fontFamily: z.string(),
    fontScale: z.number().min(0.5).max(2),
    textPos: z.enum(['bottom', 'top']),
  }),
  size: z.object({ id: z.string(), widthMm: z.number().positive().max(2000), heightMm: z.number().positive().max(2000) }),
  dpi: z.number().int().min(72).max(1200),
  extra: z.string().max(1000),
});
export type PhotoLabSettings = z.infer<typeof PhotoLabSettingsSchema>;

export const PHOTO_LAB_DEFAULTS: PhotoLabSettings = {
  task: null,
  background: { mode: 'keep', color: '#3D7DCA', studioId: 'studio-blue', gradientId: 'graduation-navy', customAssetId: null },
  face: ['lockFace'],
  outfit: 'keep',
  pose: ['keep'],
  restore: [],
  frame: { frameId: null, customFrameAssetId: null, flowers: false, lines: [], fontFamily: 'Sarabun', fontScale: 1, textPos: 'bottom' },
  size: size('4x6'),
  dpi: LAB_DEFAULT_DPI,
  extra: '',
};

/** อ่านการตั้งค่าที่บันทึกไว้ — ค่าที่เสียใช้ค่าเริ่มต้น และ "ล็อกใบหน้า" เปิดเสมอ */
export function parsePhotoLabSettings(raw: unknown): PhotoLabSettings {
  const r = PhotoLabSettingsSchema.safeParse(raw);
  const s = r.success ? r.data : PHOTO_LAB_DEFAULTS;
  return normalizeSettings(s);
}

export function normalizeSettings(s: PhotoLabSettings): PhotoLabSettings {
  const face = s.face.includes('lockFace') ? s.face : ['lockFace', ...s.face];
  // เลือกการจัดภาพได้ทีละแบบ
  const framing = s.pose.filter((p) => (POSE_FRAMING as readonly string[]).includes(p));
  const pose = framing.length > 1 ? [...s.pose.filter((p) => !framing.includes(p)), framing[framing.length - 1]!] : s.pose;
  return { ...s, face, pose };
}

export function applyTask(s: PhotoLabSettings, id: LabTaskId): PhotoLabSettings {
  const t = LAB_TASKS.find((x) => x.id === id);
  return t ? normalizeSettings(t.apply(s)) : s;
}

/** เปิด/ปิดตัวเลือก (การจัดภาพเลือกได้แบบเดียว, ล็อกใบหน้าปิดไม่ได้) */
export function toggleOption(list: string[], id: string): string[] {
  if (id === 'lockFace' || id === 'keepFace') return list.includes(id) ? list : [...list, id];
  if (list.includes(id)) return list.filter((x) => x !== id);
  if ((POSE_FRAMING as readonly string[]).includes(id)) return [...list.filter((x) => !(POSE_FRAMING as readonly string[]).includes(x)), id];
  return [...list, id];
}

export function framingOf(s: PhotoLabSettings): PoseFraming {
  return (s.pose.find((p) => (POSE_FRAMING as readonly string[]).includes(p)) as PoseFraming | undefined) ?? 'keep';
}

// ───────────────────────────── ข้อมูลภาพ ─────────────────────────────

const RATIOS: Array<[string, number]> = [
  ['1:1', 1],
  ['5:6', 5 / 6],
  ['4:5', 4 / 5],
  ['3:4', 3 / 4],
  ['2:3', 2 / 3],
  ['1:√2 (A)', 1 / Math.SQRT2],
  ['5:7', 5 / 7],
  ['9:16', 9 / 16],
];

/** อัตราส่วนภาพแบบที่คนในร้านคุ้นเคย (แนวนอนกลับด้าน) */
export function aspectLabel(w: number, h: number): string {
  if (w <= 0 || h <= 0) return '-';
  const portrait = h >= w;
  const r = portrait ? w / h : h / w;
  for (const [label, v] of RATIOS) {
    if (Math.abs(r - v) / v < 0.005) {
      if (portrait || label === '1:1') return label;
      const [a, b] = label.split(' ')[0]!.split(':');
      return `${b}:${a}${label.includes('(A)') ? ' (A)' : ''}`;
    }
  }
  return `${(w / h).toFixed(2)}:1`;
}

export interface PrintCheck {
  /** ขนาดพิมพ์ที่ภาพเต็มรูปให้ได้ที่ DPI เป้าหมาย (ซม.) */
  maxWidthCm: number;
  maxHeightCm: number;
  /** DPI จริงเมื่อพิมพ์ขนาดที่เลือก (ครอปเต็มกรอบ) */
  effectiveDpi: number;
  level: 'ok' | 'low' | 'very-low';
  message: string;
}

export function printCheck(imgW: number, imgH: number, target: { widthMm: number; heightMm: number }, dpi: number): PrintCheck {
  const maxWidthCm = Math.round((imgW / dpi) * 254) / 100;
  const maxHeightCm = Math.round((imgH / dpi) * 254) / 100;
  // ครอปแบบเต็มกรอบ: ด้านที่จำกัดคือด้านที่ภาพมีพิกเซลต่อ มม. น้อยที่สุด
  const ppmm = Math.min(imgW / target.widthMm, imgH / target.heightMm);
  const effectiveDpi = Math.round(ppmm * 25.4);
  const level = effectiveDpi >= dpi * 0.9 ? 'ok' : effectiveDpi >= dpi * 0.5 ? 'low' : 'very-low';
  const message =
    level === 'ok'
      ? `ความละเอียดพอสำหรับพิมพ์ (${effectiveDpi} DPI)`
      : level === 'low'
        ? `ความละเอียดต่ำกว่าที่ตั้งไว้ (${effectiveDpi} DPI) พิมพ์ได้แต่อาจไม่คม — แนะนำขยายภาพ ×2`
        : `ภาพเล็กเกินไปสำหรับขนาดนี้ (${effectiveDpi} DPI) — ควรขยายภาพ ×4 หรือเลือกขนาดเล็กลง`;
  return { maxWidthCm, maxHeightCm, effectiveDpi, level, message };
}

/** อ่าน DPI ที่ฝังในไฟล์ (JPEG JFIF/EXIF, PNG pHYs) — ไม่มีคืน null */
export function readImageDpi(bytes: Uint8Array): number | null {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    let p = 8;
    while (p + 12 <= bytes.length) {
      const len = ((bytes[p]! << 24) | (bytes[p + 1]! << 16) | (bytes[p + 2]! << 8) | bytes[p + 3]!) >>> 0;
      const type = String.fromCharCode(bytes[p + 4]!, bytes[p + 5]!, bytes[p + 6]!, bytes[p + 7]!);
      if (type === 'pHYs' && len >= 9) {
        const d = p + 8;
        const ppu = ((bytes[d]! << 24) | (bytes[d + 1]! << 16) | (bytes[d + 2]! << 8) | bytes[d + 3]!) >>> 0;
        return bytes[d + 8] === 1 && ppu > 0 ? Math.round(ppu * 0.0254) : null;
      }
      if (type === 'IDAT' || type === 'IEND') return null;
      p += 12 + len;
    }
    return null;
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let p = 2;
    while (p + 4 < bytes.length && bytes[p] === 0xff) {
      const marker = bytes[p + 1]!;
      const len = (bytes[p + 2]! << 8) | bytes[p + 3]!;
      const d = p + 4;
      if (marker === 0xe0 && bytes[d] === 0x4a && bytes[d + 1] === 0x46 && bytes[d + 2] === 0x49 && bytes[d + 3] === 0x46) {
        const unit = bytes[d + 7];
        const x = (bytes[d + 8]! << 8) | bytes[d + 9]!;
        if (x > 1 && unit === 1) return x;
        if (x > 1 && unit === 2) return Math.round(x * 2.54);
      }
      if (marker === 0xe1 && bytes[d] === 0x45 && bytes[d + 1] === 0x78 && bytes[d + 2] === 0x69 && bytes[d + 3] === 0x66) {
        const v = exifDpi(bytes, d + 6, len - 8);
        if (v) return v;
      }
      if (marker === 0xda) break;
      p += 2 + len;
    }
  }
  return null;
}

function exifDpi(b: Uint8Array, tiff: number, size: number): number | null {
  if (tiff + 8 > b.length || size < 8) return null;
  const le = b[tiff] === 0x49;
  const u16 = (o: number) => (le ? b[o]! | (b[o + 1]! << 8) : (b[o]! << 8) | b[o + 1]!);
  const u32 = (o: number) => (le ? (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0 : ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0);
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > b.length) return null;
  const n = u16(ifd);
  let xres: number | null = null;
  let unit = 2;
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > b.length) break;
    const tag = u16(e);
    if (tag === 0x011a) {
      const off = tiff + u32(e + 8);
      if (off + 8 <= b.length) {
        const den = u32(off + 4);
        xres = den ? u32(off) / den : null;
      }
    } else if (tag === 0x0128) unit = u16(e + 8);
  }
  if (!xres || xres <= 1) return null;
  return Math.round(unit === 3 ? xres * 2.54 : xres);
}

export const LAB_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif';
export function isHeic(name: string, mime: string): boolean {
  return /image\/hei[cf]/i.test(mime) || /\.hei[cf]$/i.test(name);
}
export function isSupportedLabFile(name: string, mime: string): boolean {
  return /^image\/(jpeg|png|webp)$/i.test(mime) || /\.(jpe?g|png|webp)$/i.test(name) || isHeic(name, mime);
}

// ───────────────────────────── งานในเครื่อง ─────────────────────────────

/** คำสั่งปรับภาพในเครื่อง (ไม่สร้างภาพใหม่) ตามตัวเลือก */
export function photoLabLocalOps(s: PhotoLabSettings): ImageProcessOp[] {
  const r = new Set(s.restore);
  const ops: ImageProcessOp[] = [];
  if (r.has('scratches')) ops.push({ op: 'removeDust', strength: 2, scratches: true });
  if (r.has('denoise')) ops.push({ op: 'denoise', strength: 1 });
  if (r.has('levels')) ops.push({ op: 'autoLevels' });
  if (r.has('faded')) ops.push({ op: 'whiteBalance', strength: 0.8 }, { op: 'adjust', saturation: 1.12 });
  if (s.face.includes('faceLight')) ops.push({ op: 'adjust', brightness: 1.06, gamma: 1.08 });
  if (s.face.includes('smoothSkin')) ops.push({ op: 'smoothSkin', strength: 0.6 });
  if (r.has('sharpen')) ops.push({ op: 'sharpen', sigma: 1, amount: 1 });
  return ops;
}

export function needsCutout(s: PhotoLabSettings): boolean {
  const f = framingOf(s);
  return s.background.mode !== 'keep' || f === 'auto' || f === 'half';
}

/** สิ่งที่เลือกไว้แต่ทำในเครื่องไม่ได้ (ต้องใช้บรีฟ AI) */
export function aiOnlySelections(s: PhotoLabSettings): string[] {
  const out: string[] = [];
  for (const o of FACE_OPTIONS) if (o.how === 'ai' && s.face.includes(o.id)) out.push(o.label);
  for (const o of POSE_OPTIONS) if (o.how === 'ai' && s.pose.includes(o.id)) out.push(o.label);
  for (const o of RESTORE_OPTIONS) if (o.how === 'ai' && s.restore.includes(o.id)) out.push(o.label);
  const outfit = OUTFIT_TEMPLATES.find((o) => o.id === s.outfit);
  if (outfit && outfit.id !== 'keep') out.push(`เปลี่ยนเป็น${outfit.label}`);
  return out;
}

export function backgroundFillOf(s: PhotoLabSettings): Fill | null {
  const b = s.background;
  if (b.mode === 'solid') return b.color;
  if (b.mode === 'studio') return BACKGROUND_PRESETS.find((x) => x.id === b.studioId)?.fill ?? '#FFFFFF';
  if (b.mode === 'gradient') return BACKGROUND_PRESETS.find((x) => x.id === b.gradientId)?.fill ?? '#FFFFFF';
  return null;
}

// ───────────────────────────── AI Prompt Engine ─────────────────────────────

export interface BriefImageInfo {
  width: number;
  height: number;
  isGrayscale?: boolean;
}

function fillWords(f: Fill): string {
  if (typeof f === 'string') return `สีพื้นเรียบ ${f.toUpperCase()}`;
  const cs = f.stops.map((x) => x.color.toUpperCase()).join(' → ');
  return f.type === 'radial' ? `ฉากสตูดิโอไล่แสงจากกลางภาพ (${cs})` : `ไล่เฉดสี (${cs})`;
}

/** รวมค่าที่เลือกทั้งหมดเป็นบรีฟภาษาไทยสำหรับ ChatGPT — ไม่มีชื่อ/ข้อความของลูกค้า */
export function buildPhotoLabBrief(s: PhotoLabSettings, img?: BriefImageInfo | null, opts: { outfitLabel?: string } = {}): string {
  const task = LAB_TASKS.find((t) => t.id === s.task);
  const w = labPx(s.size.widthMm, s.dpi);
  const h = labPx(s.size.heightMm, s.dpi);
  const sizeLabel = LAB_SIZES.find((x) => x.id === s.size.id)?.label ?? `${s.size.widthMm} × ${s.size.heightMm} มม.`;
  const lines: string[] = [];
  lines.push('คุณคือช่างแต่งภาพมืออาชีพของร้านถ่ายรูป กรุณาแต่งภาพบุคคลที่แนบมาตามบรีฟนี้ แล้วส่งกลับเป็นไฟล์ภาพ');
  lines.push('');
  lines.push(`ประเภทงาน: ${task?.label ?? 'แต่งภาพบุคคล'}`);
  lines.push(`ขนาดงาน: ${sizeLabel} (${(s.size.widthMm / 10).toFixed(1)} × ${(s.size.heightMm / 10).toFixed(1)} ซม.) ${s.dpi} DPI = ${w} × ${h} พิกเซล อัตราส่วน ${aspectLabel(w, h)}`);
  if (img) lines.push(`ภาพต้นฉบับ: ${img.width} × ${img.height} พิกเซล`);
  if (s.outfit.startsWith('custom:')) lines.push(`ภาพที่แนบ: ภาพที่ 1 = ภาพบุคคล (ต้นฉบับ) · ภาพที่ 2 = ภาพชุดจริงของร้าน${opts.outfitLabel ? ` "${opts.outfitLabel.slice(0, 80)}"` : ''}`);
  lines.push('');
  lines.push('กฎที่ห้ามละเมิด:');
  lines.push(`- ${FACE_OPTIONS[0]!.brief}`);
  lines.push('- ห้ามเพิ่ม ลบ หรือแก้ตัวอักษร ชื่อ ป้ายชื่อ ตราสัญลักษณ์ ยศ หรือเครื่องหมายบนชุดเอง ถ้าต้นฉบับมีให้คงไว้ตามเดิม');
  lines.push('- ภาพต้องสมจริงเหมือนถ่ายในสตูดิโอ แสงเงาเป็นธรรมชาติ ไม่ดูเป็นภาพ AI หรือภาพวาด');
  lines.push('- ห้ามใส่ข้อความ ลายน้ำ หรือกรอบใด ๆ ลงในภาพ (ร้านจะใส่ชื่อและกรอบเอง)');
  if (s.restore.includes('keepFace')) lines.push(`- ${RESTORE_OPTIONS.find((o) => o.id === 'keepFace')!.brief}`);
  lines.push('');

  const bg = backgroundFillOf(s);
  lines.push(
    `ฉากหลัง: ${
      s.background.mode === 'keep'
        ? 'คงฉากหลังเดิม'
        : s.background.mode === 'transparent'
          ? 'ตัดฉากหลังออกเป็นพื้นโปร่งใส (PNG) เส้นผมคมชัด'
          : s.background.mode === 'custom'
            ? 'เปลี่ยนเป็นฉากหลังจากภาพที่แนบเพิ่ม'
            : `${fillWords(bg!)} ไม่มีเงาของคนบนฉาก`
    }`,
  );

  const face = FACE_OPTIONS.filter((o) => o.id !== 'lockFace' && s.face.includes(o.id));
  if (face.length) {
    lines.push('ใบหน้าและทรงผม:');
    for (const o of face) lines.push(`- ${o.brief}`);
  }

  const outfit = OUTFIT_TEMPLATES.find((o) => o.id === s.outfit);
  if (s.outfit.startsWith('custom:'))
    lines.push(
      `เครื่องแต่งกาย: เปลี่ยนเป็นชุดตามภาพที่ 2 (ภาพชุดจริง${opts.outfitLabel ? ` "${opts.outfitLabel.slice(0, 80)}"` : ''}) ให้เหมือนทุกรายละเอียด — สี เนื้อผ้า ทรง ปก กระดุม ลาย และเครื่องหมายที่มีในภาพชุด ห้ามเพิ่มหรือเดาเครื่องหมายเอง ให้พอดีตัว คอเสื้อ ไหล่ และรอยพับผ้าเป็นธรรมชาติ ใบหน้าและศีรษะใช้จากภาพที่ 1 เท่านั้น`,
    );
  else if (!outfit || outfit.id === 'keep') lines.push('เครื่องแต่งกาย: คงชุดเดิม (จัดปกเสื้อให้เรียบร้อยได้)');
  else lines.push(`เครื่องแต่งกาย: เปลี่ยนเป็น${outfit.label} — ${outfit.brief} ให้พอดีตัว คอเสื้อ ไหล่ และรอยพับผ้าเป็นธรรมชาติ`);

  const pose = POSE_OPTIONS.filter((o) => s.pose.includes(o.id));
  if (pose.length) lines.push(`มุมภาพและท่าทาง: ${pose.map((o) => o.brief).join(' · ')}`);

  const restore = RESTORE_OPTIONS.filter((o) => o.id !== 'keepFace' && s.restore.includes(o.id));
  if (restore.length || img?.isGrayscale) {
    lines.push('ซ่อมภาพ:');
    for (const o of restore) lines.push(`- ${o.brief}`);
    if (img?.isGrayscale && !s.restore.includes('colorize')) lines.push('- ภาพต้นฉบับเป็นขาวดำ ให้คงเป็นภาพขาวดำ');
  }

  const extra = s.extra.trim();
  if (extra) {
    lines.push('');
    lines.push(`คำสั่งเพิ่มเติมจากร้าน: ${extra.slice(0, 1000)}`);
  }
  lines.push('');
  lines.push(`ส่งกลับ: ภาพ ${s.background.mode === 'transparent' ? 'PNG พื้นโปร่งใส' : 'PNG หรือ JPG คุณภาพสูง'} สัดส่วน ${aspectLabel(w, h)} ความละเอียดอย่างน้อย ${w} × ${h} พิกเซล (ถ้าทำได้) บุคคลอยู่กึ่งกลาง`);
  return lines.join('\n');
}

export const CHATGPT_URL = 'https://chatgpt.com/';

// ───────────────────────────── ประกอบงานพิมพ์ ─────────────────────────────

export interface LabImage {
  src: string;
  naturalWidth: number;
  naturalHeight: number;
}
export interface LabCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LabComposeInput {
  name: string;
  settings: PhotoLabSettings;
  /** ภาพคน (ตัดฉากแล้ว ถ้าเปลี่ยนฉาก) */
  person: LabImage;
  /** ส่วนของภาพที่ใช้ (พิกเซลของภาพ) — null = ทั้งภาพ */
  crop: LabCrop | null;
  /** วางแบบเห็นทั้งภาพ (เต็มตัว) แทนการครอปเต็มกรอบ */
  contain?: boolean;
  backgroundImage?: LabImage | null;
  outfit?: LabImage | null;
  frameImage?: LabImage | null;
  flowers?: LabImage | null;
}

const MM_PER_PT = 25.4 / 72;

function imageLayer(name: string, role: ImageLayer['role'], im: LabImage, crop: LabCrop | null, x: number, y: number, w: number, h: number, preserve: boolean): ImageLayer {
  return {
    id: newId('img'),
    name,
    role,
    type: 'image',
    src: im.src,
    naturalWidth: im.naturalWidth,
    naturalHeight: im.naturalHeight,
    crop,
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
  } as ImageLayer;
}

/** ครอปกลางภาพให้ได้สัดส่วนเป้าหมาย */
export function coverCrop(w: number, h: number, aspect: number): LabCrop {
  if (w / h > aspect) {
    const cw = h * aspect;
    return { x: (w - cw) / 2, y: 0, width: cw, height: h };
  }
  const ch = w / aspect;
  return { x: 0, y: (h - ch) / 2, width: w, height: ch };
}

/** สร้างงานพิมพ์จากผลแต่งภาพ: ฉาก + คน (พิกเซลจริง) + ชุดของร้าน + กรอบ + ดอกไม้ + ข้อความจริง */
export function buildPhotoLabDocument(input: LabComposeInput): DesignDocument {
  const s = input.settings;
  const W = s.size.widthMm;
  const H = s.size.heightMm;
  const doc = createEmptyDocument(input.name, W, H, s.dpi, 0, 0);
  const bg = backgroundFillOf(s);
  doc.background = s.background.mode === 'transparent' || (s.background.mode === 'keep' && !input.backgroundImage) ? '#FFFFFF' : (bg ?? '#FFFFFF');
  const layers: Layer[] = [];
  const m = Math.min(W, H);
  const frame = s.frame.frameId ? (FRAME_PRESETS.find((f) => f.id === s.frame.frameId) ?? null) : null;
  const lines = s.frame.lines.map((l) => l.trim()).filter(Boolean);
  const inset = frame || input.frameImage ? m * 0.09 : 0;
  const nameMm = m * 0.06 * s.frame.fontScale;
  const subMm = nameMm * 0.62;
  const gap = m * 0.015;
  const textH = lines.length ? nameMm * 1.3 + (lines.length - 1) * subMm * 1.35 + gap * 2 : 0;
  const top = s.frame.textPos === 'top';

  if (input.backgroundImage) {
    const b = input.backgroundImage;
    layers.push({ ...imageLayer('ฉากหลัง', 'background', b, coverCrop(b.naturalWidth, b.naturalHeight, W / H), 0, 0, W, H, false), locked: true });
  }

  // พื้นที่ภาพ (หักกรอบและแถบข้อความ)
  const ax = inset;
  const ay = inset + (top ? textH : 0);
  const aw = W - 2 * inset;
  const ah = H - 2 * inset - textH;
  const p = input.person;
  const crop = input.crop ?? { x: 0, y: 0, width: p.naturalWidth, height: p.naturalHeight };
  if (input.contain) {
    const k = Math.min(aw / crop.width, ah / crop.height);
    const pw = crop.width * k;
    const ph = crop.height * k;
    layers.push(imageLayer('บุคคล (ภาพจริง)', 'photo', p, input.crop, ax + (aw - pw) / 2, ay + ah - ph, pw, ph, true));
  } else {
    // ครอปเต็มพื้นที่ภาพ: ปรับ crop ให้สัดส่วนตรงพื้นที่ (คงจุดกึ่งกลางเดิม)
    const want = aw / ah;
    let c = { ...crop };
    if (c.width / c.height > want) {
      const nw = c.height * want;
      c = { ...c, x: c.x + (c.width - nw) / 2, width: nw };
    } else {
      const nh = c.width / want;
      c = { ...c, y: c.y + (c.height - nh) / 2, height: nh };
    }
    c.x = Math.max(0, Math.min(p.naturalWidth - c.width, c.x));
    c.y = Math.max(0, Math.min(p.naturalHeight - c.height, c.y));
    layers.push(imageLayer('บุคคล (ภาพจริง)', 'photo', p, c, ax, ay, aw, ah, true));
  }

  if (input.outfit) {
    const o = input.outfit;
    const ow = aw * 0.92;
    const oh = (ow * o.naturalHeight) / o.naturalWidth;
    layers.push(imageLayer('ชุดของร้าน (ลากปรับให้พอดีคอ)', 'graphic', o, null, ax + (aw - ow) / 2, ay + ah * 0.52, ow, oh, false));
  }
  if (input.flowers) layers.push(imageLayer('ดอกไม้ประดับ', 'graphic', input.flowers, null, 0, 0, W, H, false));
  if (frame) layers.push(...buildFrame(frame, W, H, 0, false));
  if (input.frameImage) layers.push(imageLayer('กรอบของร้าน', 'graphic', input.frameImage, null, 0, 0, W, H, false));

  const color = frame?.category === 'memorial' || isDarkFill(doc.background) ? '#FFFFFF' : '#102A43';
  let y = top ? inset + gap : H - inset - textH + gap;
  doc.requiredTexts = lines;
  lines.forEach((t, i) => {
    const sizeMm = i === 0 ? nameMm : subMm;
    const lh = sizeMm * (i === 0 ? 1.3 : 1.35);
    const layer: TextLayer = {
      id: newId('txt'),
      name: i === 0 ? 'ชื่อ' : `ข้อความ ${i + 1}`,
      role: 'text',
      type: 'text',
      text: t,
      fontFamily: s.frame.fontFamily,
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
      height: lh,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      flipX: false,
      flipY: false,
    };
    layers.push(layer);
    y += lh;
  });
  doc.layers = layers;
  return doc;
}

// ───────────────────────────── ดอกไม้ประดับ (ภาพประกอบเวกเตอร์) ─────────────────────────────

/** มาลัยดอกไม้สีขาว-เหลืองนวลที่มุมล่าง (ใช้กับรูปหน้าศพ) — SVG ขนาดเท่างาน */
export function flowerCornersSvg(widthMm: number, heightMm: number): string {
  const W = 1000;
  const H = Math.round((W * heightMm) / widthMm);
  const r = W * 0.03;
  const flower = (cx: number, cy: number, s: number, petal: string, core: string) => {
    let out = '';
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      out += `<ellipse cx="${(cx + Math.cos(a) * r * s * 0.9).toFixed(1)}" cy="${(cy + Math.sin(a) * r * s * 0.9).toFixed(1)}" rx="${(r * s * 0.7).toFixed(1)}" ry="${(r * s * 0.45).toFixed(1)}" transform="rotate(${(i * 60).toFixed(0)} ${(cx + Math.cos(a) * r * s * 0.9).toFixed(1)} ${(cy + Math.sin(a) * r * s * 0.9).toFixed(1)})" fill="${petal}" stroke="#d9d2bd" stroke-width="1.2"/>`;
    }
    return out + `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(r * s * 0.42).toFixed(1)}" fill="${core}"/>`;
  };
  const leaf = (cx: number, cy: number, a: number) => `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(r * 1.5).toFixed(1)}" ry="${(r * 0.55).toFixed(1)}" transform="rotate(${a} ${cx.toFixed(1)} ${cy.toFixed(1)})" fill="#7a9a6a" opacity="0.85"/>`;
  let g = '';
  const corner = (mirror: boolean) => {
    let c = '';
    const pts: Array<[number, number, number]> = [
      [0.02, 0.98, 1.3],
      [0.1, 0.965, 1.05],
      [0.03, 0.9, 1.05],
      [0.18, 0.975, 0.85],
      [0.05, 0.82, 0.85],
      [0.25, 0.985, 0.7],
      [0.04, 0.75, 0.7],
    ];
    for (const [fx, fy] of pts.slice(1)) c += leaf((mirror ? 1 - fx : fx) * W + (mirror ? -r : r), fy * H - r * 0.8, mirror ? 210 : -30);
    pts.forEach(([fx, fy, s], i) => {
      c += flower((mirror ? 1 - fx : fx) * W, fy * H, s, i % 3 === 1 ? '#fff8e1' : '#ffffff', i % 2 ? '#f2c94c' : '#e8b13a');
    });
    return c;
  };
  g += corner(false) + corner(true);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${g}</svg>`;
}

