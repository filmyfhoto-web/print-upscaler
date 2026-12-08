/**
 * ออกแบบป้ายจากภาพอ้างอิง (ChatGPT Assisted) — ไม่ใช้ API Key และไม่ใช้เครดิต AI ของระบบ
 * ร้านแนบภาพอ้างอิง (แนวที่อยากได้ / งานเดิม / โลโก้ / รูปที่ต้องใส่) → ระบบอ่านข้อมูลจริงจากภาพในเครื่อง
 * (ขนาด สัดส่วน สีเด่น) → ประกอบบรีฟ + Prompt ให้ ChatGPT สร้างภาพ → นำภาพกลับมาวางเป็นงานขนาดจริง
 *
 * หลักการ:
 * - ชื่องาน/ชื่อลูกค้าไม่ถูกใส่ในบรีฟเลย (ใช้ตั้งชื่อไฟล์เท่านั้น)
 * - โหมด "ภาพไม่มีตัวอักษร" (ค่าเริ่มต้น): ข้อความลูกค้าไม่ถูกส่งไป ChatGPT — บอกแค่จำนวนบรรทัด/ความยาว
 *   แล้วโปรแกรมใส่ข้อความจริงเป็นเลเยอร์ตัวอักษรที่แก้ได้ สะกดถูกทุกตัว
 * - โหมด "ให้ ChatGPT ใส่ตัวอักษร": ส่งข้อความตามจริง และเตือนว่าภาษาไทยอาจสะกดผิด ต้องตรวจทุกตัว
 */
import { createEmptyDocument, newId, type DesignDocument, type ImageLayer, type Layer, type TextLayer } from './document';
import { mmToPt } from './units';
import { normalizeThai } from './thai';
import { SIGN_UNITS, type SignUnit } from './upscale';

export function signUnitMm(u: SignUnit): number {
  return SIGN_UNITS.find((x) => x.id === u)?.mm ?? 10;
}

export interface SignJobType {
  id: string;
  label: string;
  /** แนวทางภาษาไทยในบรีฟ */
  brief: string;
  /** แนวทางภาษาอังกฤษใน Prompt (โมเดลสร้างภาพทำตามภาษาอังกฤษได้แม่นกว่า) */
  en: string;
  /** ระยะตัดตก/ระยะปลอดภัย (มม.) */
  bleedMm: number;
  safeMm: number;
  /** ขนาดแนะนำ [กว้าง, สูง, หน่วย] */
  sizes: Array<[number, number, SignUnit]>;
}

export const SIGN_JOB_TYPES: SignJobType[] = [
  {
    id: 'vinyl',
    label: 'ป้ายไวนิล / ป้ายประชาสัมพันธ์',
    brief: 'ออกแบบป้ายสำหรับพิมพ์ จัดลำดับหัวเรื่อง ข้อความรอง และภาพประกอบให้ชัดเจน อ่านได้จากระยะไกล ไม่รก เว้นพื้นที่ปลอดภัยสำหรับตัดงาน และใช้ฟอนต์ไทยอ่านง่าย',
    en: 'a large-format outdoor vinyl banner: one dominant headline zone, clear secondary information blocks, strong figure-ground contrast readable from 10+ meters, uncluttered',
    bleedMm: 30,
    safeMm: 60,
    sizes: [
      [120, 60, 'cm'],
      [200, 100, 'cm'],
      [450, 200, 'cm'],
      [500, 70, 'cm'],
    ],
  },
  {
    id: 'shop',
    label: 'ป้ายหน้าร้าน',
    brief: 'ป้ายชื่อร้านหน้าร้าน ชื่อร้านต้องเด่นที่สุด รองลงมาคือสินค้า/บริการ และเบอร์โทร ภาพสินค้าจริงชัดเจน สีสะท้อนแบรนด์',
    en: 'a storefront shop sign: the shop name is the hero element, then products/services, then contact line; product imagery large and appetizing/clear; brand colors',
    bleedMm: 30,
    safeMm: 60,
    sizes: [
      [240, 120, 'cm'],
      [300, 100, 'cm'],
      [400, 80, 'cm'],
    ],
  },
  {
    id: 'event',
    label: 'ป้ายงานบวช / งานแต่ง / งานบุญ',
    brief: 'ป้ายงานพิธี มีพื้นที่รูปบุคคลเด่น ชื่องาน วันเวลา สถานที่ ลวดลายประดับพองาม สุภาพ สมฐานะงาน',
    en: 'a Thai ceremony/event banner (ordination, wedding, merit-making): a prominent portrait area, elegant ornamental Thai motifs used sparingly, refined and festive',
    bleedMm: 30,
    safeMm: 60,
    sizes: [
      [240, 120, 'cm'],
      [300, 150, 'cm'],
      [120, 240, 'cm'],
    ],
  },
  {
    id: 'backdrop',
    label: 'ฉากหลังเวที / Backdrop',
    brief: 'ฉากหลังเวทีขนาดใหญ่ หัวข้องานอยู่ช่วงบนกลาง ด้านล่างเว้นว่าง (คนยืนบังได้) ตราหน่วยงานด้านบน ภาพสวยเต็มพื้นที่',
    en: 'a stage backdrop: event title in the upper-center third, keep the lower third calm and low-detail because people stand in front, organizer logos along the top, full-bleed scenic background',
    bleedMm: 30,
    safeMm: 80,
    sizes: [
      [400, 250, 'cm'],
      [600, 300, 'cm'],
      [800, 400, 'cm'],
    ],
  },
  {
    id: 'rollup',
    label: 'โรลอัพ / X-Stand',
    brief: 'ป้ายแนวตั้ง โลโก้และหัวข้ออยู่ช่วงบน ภาพหลักกลาง ข้อมูลติดต่อช่วงล่างเหนือฐาน 15 ซม. (ส่วนล่างสุดจะถูกฐานบัง)',
    en: 'a vertical roll-up banner: logo and headline at the top, hero image in the middle, contact info low but above the bottom 15 cm which is hidden by the stand base',
    bleedMm: 10,
    safeMm: 40,
    sizes: [
      [80, 200, 'cm'],
      [60, 160, 'cm'],
      [85, 200, 'cm'],
    ],
  },
  {
    id: 'poster',
    label: 'โปสเตอร์ / ใบปลิว',
    brief: 'โปสเตอร์อ่านระยะใกล้ จัดกริดชัด หัวข้อเด่น รายละเอียดเป็นข้อ ๆ มีจุดเรียกร้องให้ทำ (เบอร์โทร / QR)',
    en: 'a printed poster/flyer read at arm’s length: clear grid, bold headline, details as short bullet blocks, a call-to-action area for phone number or QR code',
    bleedMm: 3,
    safeMm: 5,
    sizes: [
      [29.7, 42, 'cm'],
      [21, 29.7, 'cm'],
      [42, 59.4, 'cm'],
    ],
  },
  {
    id: 'memorial',
    label: 'ป้ายงานศพ / ไว้อาลัย',
    brief: 'ป้ายไว้อาลัย สุภาพ เรียบง่าย โทนขาว-ดำ-เทา หรือขาว-ทอง พื้นที่รูปผู้วายชนม์เด่นตรงกลาง ไม่ใช้สีสด',
    en: 'a Thai funeral/memorial sign: respectful and calm, white-black-grey or white-gold palette, central portrait area, no saturated colors, no playful elements',
    bleedMm: 30,
    safeMm: 60,
    sizes: [
      [120, 240, 'cm'],
      [100, 150, 'cm'],
      [240, 120, 'cm'],
    ],
  },
  {
    id: 'menu',
    label: 'เมนู / ป้ายราคา',
    brief: 'เมนูร้าน จัดเป็นหมวดหมู่ชัดเจน รูปอาหารจริงน่ากิน ราคาเด่นอ่านง่าย',
    en: 'a restaurant menu board: clearly grouped sections, appetizing real food photography, prices easy to scan',
    bleedMm: 3,
    safeMm: 6,
    sizes: [
      [29.7, 42, 'cm'],
      [60, 90, 'cm'],
      [120, 60, 'cm'],
    ],
  },
  {
    id: 'label',
    label: 'สติกเกอร์ / ฉลากสินค้า',
    brief: 'ฉลากสินค้า ชื่อแบรนด์และชื่อสินค้าชัด ภาพลักษณ์น่าเชื่อถือ เว้นพื้นที่ข้อมูลตามกฎหมาย (ส่วนประกอบ/อย./วันผลิต)',
    en: 'a product label/sticker: brand and product name prominent, trustworthy packaging look, leave a clean area for regulatory info',
    bleedMm: 2,
    safeMm: 3,
    sizes: [
      [10, 10, 'cm'],
      [13, 19, 'in'],
      [8, 5, 'cm'],
    ],
  },
];

export type SignRefRole = 'style' | 'source' | 'element' | 'logo' | 'background';
export const SIGN_REF_ROLES: Array<{ id: SignRefRole; label: string; hint: string }> = [
  { id: 'style', label: 'แนวทางดีไซน์', hint: 'อยากได้ลักษณะแบบนี้ (โครง สี ฟอนต์) — ไม่ลอกข้อความ/โลโก้' },
  { id: 'source', label: 'ภาพต้นฉบับ (งานเดิม)', hint: 'ปรับปรุง/ทำใหม่จากงานนี้' },
  { id: 'element', label: 'รูปที่ต้องใส่ในงาน', hint: 'รูปคน/สินค้า/สถานที่จริง — ห้ามเปลี่ยนหน้าหรือตัวสินค้า' },
  { id: 'logo', label: 'โลโก้', hint: 'ใช้ตามจริง ห้ามวาดใหม่' },
  { id: 'background', label: 'ฉากหลัง', hint: 'ใช้เป็นพื้นหลังของงาน' },
];

export interface SignRefInfo {
  name: string;
  role: SignRefRole;
  width: number;
  height: number;
  palette: string[];
}

export type SignTextMode = 'no-text' | 'ai-text';

export interface SignBriefInput {
  jobType: string;
  width: number;
  height: number;
  unit: SignUnit;
  dpi: number;
  /** โทนสี / สไตล์ (ว่าง = ตามรูปอ้างอิง) */
  tone: string;
  /** รายละเอียดงานที่ต้องการ (เหมือนบอกช่าง) */
  description: string;
  /** ข้อความที่ต้องมีในงาน บรรทัดละข้อความ (บรรทัดแรก = หัวเรื่อง) */
  texts: string;
  textMode: SignTextMode;
  extra: string;
  refs: SignRefInfo[];
}

export const SIGN_BRIEF_MAX_REFS = 12;
export const SIGN_BRIEF_TEXT_MAX_LINES = 12;

export function signTextLines(texts: string): string[] {
  return texts
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, SIGN_BRIEF_TEXT_MAX_LINES);
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

/** อัตราส่วนอ่านง่าย เช่น 9:4, 2:1 (ใช้ทศนิยมถ้าตัวเลขใหญ่เกิน) */
export function ratioLabel(w: number, h: number): string {
  if (!(w > 0 && h > 0)) return '—';
  const a = Math.round(w * 10);
  const b = Math.round(h * 10);
  const g = gcd(a, b);
  const x = a / g;
  const y = b / g;
  if (x <= 32 && y <= 32) return `${x}:${y}`;
  return w >= h ? `${(w / h).toFixed(2)}:1` : `1:${(h / w).toFixed(2)}`;
}

/** DPI ที่พอเหมาะกับขนาดป้าย (ป้ายใหญ่ดูไกล ไม่ต้องใช้ 300 DPI) */
export function recommendedSignDpi(widthMm: number, heightMm: number): number {
  const long = Math.max(widthMm, heightMm);
  if (long >= 4000) return 72;
  if (long >= 1500) return 100;
  if (long >= 600) return 150;
  return 300;
}

export interface SignReadiness {
  ok: boolean;
  widthMm: number;
  heightMm: number;
  bleedMm: number;
  safeMm: number;
  targetPx: { width: number; height: number };
  withBleedPx: { width: number; height: number };
  orientation: 'แนวนอน' | 'แนวตั้ง' | 'จัตุรัส';
  ratio: string;
  recommendedDpi: number;
  /** ความละเอียดของภาพต้นฉบับ/ฉากหลังหากขยายเต็มพื้นที่ (ไม่ยืด) */
  refDpi: { name: string; dpi: number } | null;
  notes: string[];
  warnings: string[];
}

const fmtCm = (mm: number) => {
  const cm = mm / 10;
  return Number.isInteger(cm) ? `${cm}` : cm.toFixed(1);
};

export function signReadiness(input: Pick<SignBriefInput, 'jobType' | 'width' | 'height' | 'unit' | 'dpi' | 'refs'>): SignReadiness {
  const job = SIGN_JOB_TYPES.find((j) => j.id === input.jobType) ?? SIGN_JOB_TYPES[0]!;
  const k = signUnitMm(input.unit);
  const widthMm = input.width * k;
  const heightMm = input.height * k;
  const ok = widthMm > 0 && heightMm > 0 && widthMm <= 20000 && heightMm <= 20000 && input.dpi >= 72 && input.dpi <= 1200;
  const px = (mm: number) => Math.round((mm / 25.4) * input.dpi);
  const b = job.bleedMm;
  const rec = recommendedSignDpi(widthMm, heightMm);
  const notes: string[] = [];
  const warnings: string[] = [];
  if (!ok) warnings.push('กรอกขนาดงานให้ถูกต้อง (ไม่เกิน 20 เมตรต่อด้าน) และ DPI 72–1200');
  notes.push(`รวมเผื่อตัด ${fmtCm(b)} ซม./ด้าน: ${fmtCm(widthMm + 2 * b)} × ${fmtCm(heightMm + 2 * b)} ซม. · Safe ${fmtCm(job.safeMm)} ซม.`);
  if (ok && input.dpi > rec) notes.push(`ป้ายขนาดนี้ใช้ ${rec} DPI ก็พอ (ดูจากระยะไกล) — ไฟล์เล็กลงมาก`);
  if (ok && px(widthMm) * px(heightMm) > 400e6) warnings.push('ไฟล์ใหญ่มาก (เกิน 400 ล้านพิกเซล) — ลด DPI เพื่อให้ส่งออกได้เร็วและเปิดได้ทุกเครื่อง');
  const pool = input.refs.filter((r) => r.role === 'source' || r.role === 'background');
  let refDpi: SignReadiness['refDpi'] = null;
  if (ok && pool.length) {
    const best = [...pool].sort((a, c) => c.width * c.height - a.width * a.height)[0]!;
    // ขยายให้เต็มงานโดยไม่ยืด (cover) → ด้านที่ต้องขยายมากที่สุดกำหนด DPI
    const cover = Math.min(best.width / (widthMm / 25.4), best.height / (heightMm / 25.4));
    refDpi = { name: best.name, dpi: Math.round(cover * 10) / 10 };
    if (refDpi.dpi < Math.min(input.dpi, rec)) warnings.push(`ความละเอียดภาพต้นฉบับหากเต็มพื้นที่โดยไม่ยืด: ประมาณ ${refDpi.dpi} DPI (ต่ำกว่าเป้าหมาย) — ควรขยายภาพ (Upscale) หรือทำใหม่`);
    else notes.push(`ความละเอียดภาพต้นฉบับหากเต็มพื้นที่: ประมาณ ${refDpi.dpi} DPI (พอใช้)`);
  }
  notes.push('ภาพจาก ChatGPT มักได้ราว 1,024–1,536 px ต่อด้าน — งานใหญ่ต้องขยายภาพก่อนพิมพ์ (ปุ่ม "ขยายภาพ")');
  return {
    ok,
    widthMm,
    heightMm,
    bleedMm: b,
    safeMm: job.safeMm,
    targetPx: { width: px(widthMm), height: px(heightMm) },
    withBleedPx: { width: px(widthMm + 2 * b), height: px(heightMm + 2 * b) },
    orientation: widthMm === heightMm ? 'จัตุรัส' : widthMm > heightMm ? 'แนวนอน' : 'แนวตั้ง',
    ratio: ratioLabel(widthMm, heightMm),
    recommendedDpi: rec,
    refDpi,
    notes,
    warnings,
  };
}

const ROLE_EN: Record<SignRefRole, string> = {
  style:
    'STYLE REFERENCE — closely follow its layout structure, visual hierarchy, color palette, typography weight/feel, decorative elements and overall finish. Do NOT copy its words, logos, people or brand marks.',
  source: 'SOURCE ARTWORK — this is the existing design to redesign/improve: keep its purpose and information structure, make it cleaner, sharper and more professional.',
  element: 'PHOTO TO INCLUDE — use this exact photo subject (person/product/place). Do not change faces, identity, product shape, labels or colors; only cut out and place it naturally.',
  logo: 'LOGO — place it exactly as provided. Do not redraw, restyle, recolor or alter it in any way.',
  background: 'BACKGROUND — use this image as the background of the design (it may be extended to fit the canvas).',
};

function refLines(refs: SignRefInfo[], thai: boolean): string[] {
  return refs.slice(0, SIGN_BRIEF_MAX_REFS).map((r, i) => {
    const role = SIGN_REF_ROLES.find((x) => x.id === r.role)!;
    const pal = r.palette.length ? (thai ? ` · สีเด่น ${r.palette.join(' ')}` : ` Dominant colors: ${r.palette.join(', ')}.`) : '';
    return thai ? `${i + 1}. ${role.label} (${r.width} × ${r.height} px อัตราส่วน ${ratioLabel(r.width, r.height)}) — ${role.hint}${pal}` : `Image ${i + 1}: ${ROLE_EN[r.role]}${pal}`;
  });
}

function sizeLine(r: SignReadiness): string {
  return `${fmtCm(r.widthMm)} × ${fmtCm(r.heightMm)} ซม. (${r.orientation} อัตราส่วน ${r.ratio})`;
}

function textSlotsEn(lines: string[]): string[] {
  return lines.map((t, i) => `${i === 0 ? 'Headline zone' : `Text line ${i + 1}`}: an empty, calm area large enough for about ${normalizeThai(t).length} Thai characters${i === 0 ? ' in very large bold type' : ''}`);
}

export interface SignBriefOutput {
  /** บรีฟงานภาษาไทย (อ่านง่าย ส่งให้ ChatGPT หรือช่างก็ได้) */
  brief: string;
  /** Prompt สำหรับสร้างภาพ (อังกฤษ + ข้อความไทยตามจริง) */
  prompt: string;
  /** ให้ ChatGPT วิเคราะห์ภาพอ้างอิงก่อน แล้วเสนอ Prompt */
  analyze: string;
  readiness: SignReadiness;
  /** ข้อความไทยที่อยู่ในบรีฟ (โหมด no-text = ไม่มี) */
  sentTexts: string[];
}

export function buildSignReferenceBrief(input: SignBriefInput): SignBriefOutput {
  const job = SIGN_JOB_TYPES.find((j) => j.id === input.jobType) ?? SIGN_JOB_TYPES[0]!;
  const r = signReadiness(input);
  const lines = signTextLines(input.texts);
  const tone = input.tone.trim().slice(0, 300);
  const desc = input.description.trim().slice(0, 1500);
  const extra = input.extra.trim().slice(0, 1500);
  const refs = input.refs.slice(0, SIGN_BRIEF_MAX_REFS);
  const aiText = input.textMode === 'ai-text';
  const palette = [...new Set(refs.filter((x) => x.role === 'style' || x.role === 'source').flatMap((x) => x.palette))].slice(0, 6);
  const safePct = Math.round((r.safeMm / Math.min(r.widthMm || 1, r.heightMm || 1)) * 100);

  // ── บรีฟงาน (ไทย) ──
  const b: string[] = [];
  b.push(`ประเภทงาน: ${job.label}`);
  b.push(`ขนาดงาน: ${sizeLine(r)} · ${input.dpi} DPI = ${r.targetPx.width.toLocaleString()} × ${r.targetPx.height.toLocaleString()} px`);
  b.push(`โทนสี / สไตล์: ${tone || (refs.length ? 'ตามรูปอ้างอิง' : 'ตามความเหมาะสมของงาน')}${palette.length ? ` (สีจากรูปอ้างอิง: ${palette.join(' ')})` : ''}`);
  if (desc) {
    b.push('');
    b.push('รายละเอียดงาน:');
    b.push(desc);
  }
  b.push('');
  if (aiText) {
    if (lines.length) {
      b.push('ข้อความที่ต้องมี (ใช้ตามนี้ทุกตัวอักษร ห้ามเพิ่ม/ลด/แก้):');
      lines.forEach((t, i) => b.push(`${i === 0 ? 'หัวเรื่อง' : `บรรทัด ${i + 1}`}: "${t}"`));
    } else b.push('ยังไม่ระบุข้อความ ให้ถอดเฉพาะข้อความที่อ่านได้ชัดจากภาพหากเกี่ยวข้อง ห้ามเดา');
  } else {
    b.push('ตัวอักษร: ห้ามใส่ตัวอักษร ตัวเลข หรือลายน้ำใด ๆ ในภาพ — เว้นพื้นที่ว่างสำหรับข้อความ (ร้านจะใส่ข้อความจริงเองในโปรแกรม)');
    if (lines.length) b.push(`พื้นที่ข้อความที่ต้องเว้น: ${lines.length} บรรทัด — ${lines.map((t, i) => `${i === 0 ? 'หัวเรื่อง' : `บรรทัด ${i + 1}`} ~${normalizeThai(t).length} ตัวอักษร`).join(', ')}`);
  }
  if (refs.length) {
    b.push('');
    b.push('รูปภาพอ้างอิงที่แนบ (เรียงตามลำดับ):');
    b.push(...refLines(refs, true));
  }
  b.push('');
  b.push('คำสั่งเพิ่มเติม:');
  b.push(extra || 'ไม่มีคำสั่งเพิ่มเติม');
  b.push('');
  b.push('ข้อกำหนด:');
  if (aiText) b.push('- คงข้อความภาษาไทยทุกคำ ห้ามสะกดหรือเดาข้อความที่อ่านไม่ชัด');
  b.push('- จัดองค์ประกอบสมดุล ไม่บิดเบี้ยวหรือยืดภาพผิดสัดส่วน');
  b.push('- ภาพคมชัด สีสมจริง ไม่ดูเป็น AI เกินไป');
  b.push('- เป็นงานแบนหน้าตรงพร้อมพิมพ์ ห้ามทำเป็นภาพม็อกอัป (ป้ายติดผนัง/มีมุมมอง/มีกรอบรอบภาพ)');
  b.push('- รูปบุคคล/สินค้า/โลโก้ที่แนบ ต้องใช้ตามจริง ห้ามเปลี่ยนใบหน้าหรือวาดโลโก้ใหม่');
  b.push(`- เตรียมงานสำหรับพิมพ์: เผื่อตัด ${fmtCm(r.bleedMm)} ซม. และวางข้อความห่างขอบสำเร็จอย่างน้อย ${fmtCm(r.safeMm)} ซม.`);
  b.push('');
  b.push('แนวทางการทำงาน:');
  b.push(job.brief);

  // ── Prompt สำหรับสร้างภาพ ──
  const p: string[] = [];
  p.push(`Create ONE finished, print-ready design: ${job.en}.`);
  p.push(`Canvas: ${r.orientation === 'แนวนอน' ? 'landscape' : r.orientation === 'แนวตั้ง' ? 'portrait' : 'square'}, aspect ratio exactly ${r.ratio} (final print ${fmtCm(r.widthMm)} × ${fmtCm(r.heightMm)} cm). If that exact ratio is not available, use the closest wider/taller canvas and extend the background — never squash or stretch content.`);
  p.push('Flat, front-facing artwork only: no mockup, no wall, no perspective, no frame or border around the image, no shadows of a physical sign.');
  if (refs.length) {
    p.push('');
    p.push('Reference images (attached in this order):');
    p.push(...refLines(refs, false));
  }
  p.push('');
  if (aiText) {
    if (lines.length) {
      p.push('TEXT — render exactly these Thai words, character by character, correct Thai spelling, tone marks and vowels; no other words, no English translation, no placeholder text:');
      lines.forEach((t, i) => p.push(`${i === 0 ? 'Headline (largest)' : `Line ${i + 1}`}: "${t}"`));
    } else p.push('TEXT — do not invent any text. Only reuse text that is clearly legible in the source artwork.');
  } else {
    p.push('ABSOLUTELY NO TEXT: no letters, numbers, Thai or English words, signatures or watermarks anywhere in the image. Leave clean empty areas where the shop will typeset real Thai text later:');
    p.push(...(lines.length ? textSlotsEn(lines) : ['Headline zone: a large calm area for a short title', 'Info zone: a smaller calm area for 2–3 lines of details']));
  }
  p.push('');
  p.push(`Style & color: ${tone ? `${tone} (Thai: ${tone})` : refs.some((x) => x.role === 'style') ? 'match the style reference' : 'professional, appropriate for the job'}${palette.length ? `; palette ${palette.join(', ')}` : ''}.`);
  if (desc) p.push(`Brief from the shop (Thai): ${desc}`);
  if (extra) p.push(`Extra instructions (Thai): ${extra}`);
  p.push(
    `Print rules: extend the background fully to every edge (bleed); keep all important content at least ${safePct}% of the short side away from the edges; high contrast; sharp, realistic, natural lighting; not overly AI-looking; balanced composition.`,
  );

  // ── วิเคราะห์จากรูป ──
  const a: string[] = [];
  a.push(`ช่วยวิเคราะห์รูปภาพอ้างอิงที่แนบ ${refs.length ? `(${refs.length} รูป)` : ''} เพื่อใช้ออกแบบ${job.label} ขนาด ${sizeLine(r)} ก่อนสร้างภาพ`.replace(/\s+\(/, ' ('));
  if (refs.length) {
    a.push('');
    a.push(...refLines(refs, true));
  }
  a.push('');
  a.push('ตอบเป็นข้อ ๆ:');
  a.push('1) โครงสร้างเลย์เอาต์ (แบ่งพื้นที่ซ้าย/ขวา/บน/ล่าง กี่ส่วน อะไรอยู่ตรงไหน)');
  a.push('2) ลำดับความสำคัญของข้อความและภาพ (อะไรเด่นที่สุด)');
  a.push('3) ชุดสีเป็นรหัส HEX และบทบาทของแต่ละสี');
  a.push('4) ลักษณะตัวอักษร (หนา/บาง มีหัว/ไม่มีหัว ขอบ เงา ไล่สี)');
  a.push('5) องค์ประกอบตกแต่ง (ลวดลาย แสง ริบบิ้น ไอคอน กรอบ)');
  a.push('6) สิ่งที่ควรคง และสิ่งที่ควรปรับให้เหมาะกับงานพิมพ์ขนาดนี้');
  a.push(`7) สรุปเป็น Prompt ภาษาอังกฤษ 1 ชุดสำหรับสร้างภาพสัดส่วน ${r.ratio} ${aiText ? 'พร้อมข้อความไทยตามที่ร้านกำหนด' : 'โดยไม่มีตัวอักษรในภาพ (เว้นพื้นที่ข้อความ)'}`);
  a.push('ยังไม่ต้องสร้างภาพจนกว่าจะสั่ง และห้ามคัดลอกข้อความ โลโก้ หรือบุคคลจากภาพแนวทางดีไซน์');

  return { brief: b.join('\n'), prompt: p.join('\n'), analyze: a.join('\n'), readiness: r, sentTexts: aiText ? lines : [] };
}

/** สีเด่นของภาพจากพิกเซล RGBA (ละเว้นพิกเซลโปร่งใส) — ปัดสีเป็นกลุ่ม 4 บิตแล้วเลือกกลุ่มที่พบมากและต่างกันพอ */
export function extractPalette(rgba: ArrayLike<number>, count = 5, minDistance = 48): string[] {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if ((rgba[i + 3] ?? 255) < 128) continue;
    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const e = buckets.get(key);
    if (e) {
      e.n++;
      e.r += r;
      e.g += g;
      e.b += b;
    } else buckets.set(key, { n: 1, r, g, b });
  }
  const sorted = [...buckets.values()].sort((x, y) => y.n - x.n).map((e) => [e.r / e.n, e.g / e.n, e.b / e.n] as const);
  const out: Array<readonly [number, number, number]> = [];
  for (const c of sorted) {
    if (out.every((o) => Math.hypot(o[0] - c[0], o[1] - c[1], o[2] - c[2]) >= minDistance)) out.push(c);
    if (out.length >= count) break;
  }
  return out.map((c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase());
}

export interface SignImageInput {
  src: string;
  naturalWidth: number;
  naturalHeight: number;
}

/** เลเยอร์ภาพเต็มงานรวมระยะตัดตก (ครอปกลางให้สัดส่วนพอดี) — ล็อกไว้เป็นฉากหลัง */
export function signCoverImageLayer(im: SignImageInput, W: number, H: number, bleed: number, name: string, opts: { visible?: boolean; role?: ImageLayer['role'] } = {}): ImageLayer {
  const fw = W + 2 * bleed;
  const fh = H + 2 * bleed;
  const aspect = fw / fh;
  let crop = { x: 0, y: 0, width: im.naturalWidth, height: im.naturalHeight };
  if (im.naturalWidth / im.naturalHeight > aspect) {
    const cw = im.naturalHeight * aspect;
    crop = { x: (im.naturalWidth - cw) / 2, y: 0, width: cw, height: im.naturalHeight };
  } else {
    const ch = im.naturalWidth / aspect;
    crop = { x: 0, y: (im.naturalHeight - ch) / 2, width: im.naturalWidth, height: ch };
  }
  return {
    id: newId('img'),
    name,
    role: opts.role ?? 'background',
    type: 'image',
    src: im.src,
    naturalWidth: im.naturalWidth,
    naturalHeight: im.naturalHeight,
    crop,
    x: -bleed,
    y: -bleed,
    width: fw,
    height: fh,
    rotation: 0,
    opacity: 1,
    locked: true,
    visible: opts.visible ?? true,
    flipX: false,
    flipY: false,
    preserveOriginal: false,
    cornerRadius: 0,
    mask: 'none',
  } as ImageLayer;
}

/**
 * นำภาพจาก ChatGPT มาทำเป็นงานพิมพ์ขนาดจริง: ภาพเต็มพื้นที่ (รวมระยะตัดตก ครอปกลางไม่ยืด)
 * + โหมดไม่มีตัวอักษร: ใส่ข้อความจริงเป็นเลเยอร์ตัวอักษร (แก้ได้ สะกดตรงทุกตัว) ให้ร้านลากจัดตำแหน่ง
 */
export function buildSignDocumentFromImage(input: {
  name: string;
  jobType: string;
  widthMm: number;
  heightMm: number;
  dpi: number;
  image: SignImageInput;
  texts: string[];
  addTextLayers: boolean;
}): DesignDocument {
  const job = SIGN_JOB_TYPES.find((j) => j.id === input.jobType) ?? SIGN_JOB_TYPES[0]!;
  const W = input.widthMm;
  const H = input.heightMm;
  const bleed = job.bleedMm;
  const safe = Math.min(job.safeMm, Math.min(W, H) * 0.2);
  const doc = createEmptyDocument(input.name, W, H, Math.max(72, Math.min(1200, Math.round(input.dpi))), bleed, safe);
  const layers: Layer[] = [signCoverImageLayer(input.image, W, H, bleed, 'ภาพจาก ChatGPT (ฉากหลัง)')];
  const lines = input.addTextLayers ? input.texts.map((t) => t.trim()).filter(Boolean).slice(0, SIGN_BRIEF_TEXT_MAX_LINES) : [];
  if (lines.length) {
    const areaW = W - 2 * safe;
    const areaH = H - 2 * safe;
    const headMm = Math.min(areaH * 0.22, (areaW / Math.max(4, normalizeThai(lines[0]!).length)) * 1.6);
    const subMm = Math.min(headMm * 0.5, areaH * 0.09);
    const total = headMm * 1.3 + (lines.length - 1) * subMm * 1.4;
    let y = safe + Math.max(0, (areaH - total) / 2);
    lines.forEach((t, i) => {
      const mm = i === 0 ? headMm : subMm;
      const lh = mm * (i === 0 ? 1.3 : 1.4);
      const layer: TextLayer = {
        id: newId('txt'),
        name: i === 0 ? 'หัวเรื่อง' : `ข้อความ ${i + 1}`,
        role: 'text',
        type: 'text',
        text: t,
        fontFamily: i === 0 ? 'Kanit' : 'Prompt',
        fontSize: Math.round(mmToPt(mm) * 10) / 10,
        fontWeight: i === 0 ? 700 : 500,
        fontStyle: 'normal',
        fill: '#FFFFFF',
        textAlign: 'center',
        lineHeight: 1.2,
        charSpacing: 0,
        underline: false,
        strokes: [{ color: '#102A43', width: Math.max(0.3, mm * 0.08) }],
        curve: 0,
        x: safe,
        y,
        width: areaW,
        height: lh,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        flipX: false,
        flipY: false,
        shadow: { color: 'rgba(0,0,0,0.45)', blur: mm * 0.12, offsetX: mm * 0.03, offsetY: mm * 0.05 },
      };
      layers.push(layer);
      y += lh;
    });
    doc.requiredTexts = lines;
  }
  doc.layers = layers;
  return doc;
}
