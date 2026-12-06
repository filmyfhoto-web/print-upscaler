/**
 * พร้อมท์ออกแบบเลย์เอาต์ — ใช้ร่วมกันระหว่างเซิร์ฟเวอร์ (Claude/GPT ผ่าน API) และโหมด GPT Assisted
 * (โหมดหลัง: พนักงานคัดลอกพร้อมท์ไปวางใน ChatGPT เอง แล้ววางคำตอบ JSON กลับมา — ไม่ต้องมี API Key)
 */
import { z } from 'zod';
import { AiLayoutResponseSchema, AiElementSchema, type AiAssetInfo, type AiLayoutResponse } from './ai-layout';

export interface LayoutPromptInput {
  prompt: string;
  widthMm: number;
  heightMm: number;
  colorTone: string;
  variants: number;
  requiredTexts: string[];
  assets: AiAssetInfo[];
  /** ภาพที่แนบให้ AI ดู (ใช้แค่ชื่อในข้อความ) */
  images?: Array<{ label: string }>;
  allowGeneratedBackground: boolean;
  allowExtraCopy: boolean;
}

const FONTS = 'Sarabun (อ่านง่าย ทางการ), Prompt (ทันสมัย), Kanit (หนา ตัวโปสเตอร์), Krub, Mitr, Chakra Petch (เทคโนโลยี), Bai Jamjuree, Charm (ลายมือ หรูหรา งานพิธี), Pridi, Taviraj (มีหัว ทางการ)';

export const LAYOUT_SYSTEM_PROMPT = `คุณคือนักออกแบบกราฟิกงานพิมพ์มืออาชีพของร้านป้ายในประเทศไทย (NATTA GROUP)
หน้าที่ของคุณคือออกแบบ "เลย์เอาต์" ของป้าย/สื่อสิ่งพิมพ์ เป็น JSON ที่ระบบจะแปลงเป็นเลเยอร์จริงบนแคนวาส
(ข้อความ รูปภาพ โลโก้ พื้นหลัง กรอบ กราฟิก แยกกันทุกชิ้น)

กฎสำคัญ:
1. ข้อความ: ใช้ข้อความของลูกค้า "ตรงตัวอักษรทุกตัว" ห้ามสะกดใหม่ ห้ามเปลี่ยนสระ/วรรณยุกต์ ห้ามแปล ห้ามย่อ
   คุณขึ้นบรรทัดใหม่ (\\n) ระหว่างคำได้เพื่อให้สวยงาม แต่ต้องไม่ตัดกลางคำ
2. ข้อความต้องเป็นเลเยอร์ kind="text" เสมอ ห้ามใส่ข้อความใน imagePrompt ของพื้นหลัง
3. รูปภาพ/โลโก้: ใช้ได้เฉพาะ assetId ที่ให้ไว้ในรายการเท่านั้น รูปบุคคลเป็นรูปจริง ห้ามขอให้สร้างใบหน้าใหม่
   วางกรอบรูปตามสัดส่วนภาพจริง (ระบบจะรักษาสัดส่วนให้)
4. พิกัดเป็น % ของขนาดงาน วัตถุสำคัญ (ข้อความ โลโก้) ต้องอยู่ห่างขอบอย่างน้อย 4% (Safe Zone)
5. ป้ายขนาดใหญ่มองจากระยะไกล: หัวเรื่องควรสูง 8-20% ของความสูงงาน ใช้สีตัดกันชัดเจน
   ข้อความบนพื้นที่มีลวดลายให้ใส่เส้นขอบ (strokes) หรือเงา
6. เรียง elements จากล่างสุดไปบนสุด (shape/กรอบพื้นหลังก่อน แล้วรูป แล้วข้อความ)
7. ฟอนต์ที่มี: ${FONTS}
8. แต่ละแบบ (variant) ต้องแตกต่างกันจริงในเลย์เอาต์/โทน ไม่ใช่แค่เปลี่ยนสี
9. ตอบเป็น JSON ตาม schema เท่านั้น`;

export function buildLayoutUserText(req: LayoutPromptInput): string {
  const orientation = req.widthMm >= req.heightMm ? 'แนวนอน' : 'แนวตั้ง';
  const lines = [
    `ขนาดงาน: ${(req.widthMm / 10).toFixed(1)} × ${(req.heightMm / 10).toFixed(1)} ซม. (${orientation}, สัดส่วน ${(req.widthMm / req.heightMm).toFixed(3)}:1)`,
    `โทนสีที่ต้องการ: ${req.colorTone || 'ให้นักออกแบบเลือกตามความเหมาะสม'}`,
    `จำนวนแบบที่ต้องการ: ${req.variants}`,
    '',
    'รายละเอียดงานจากลูกค้า:',
    req.prompt.trim(),
    '',
    'ข้อความที่ต้องใช้ (คัดลอกตรงตัวอักษร ทุกบรรทัดต้องอยู่ในงาน):',
    ...(req.requiredTexts.length ? req.requiredTexts.map((t, i) => `${i + 1}. «${t}»`) : ['(ลูกค้าไม่ได้ระบุ ให้ใช้ข้อความจากรายละเอียดงาน)']),
    '',
    req.allowExtraCopy
      ? 'อนุญาตให้เพิ่มข้อความประกอบสั้น ๆ ได้ (เช่น คำโปรย) แต่ข้อความลูกค้าต้องตรงตัวอักษร'
      : 'ห้ามเพิ่มข้อความอื่นนอกเหนือจากข้อความลูกค้า',
    '',
    'รูปภาพที่มี (ใช้ assetId นี้เท่านั้น):',
    ...(req.assets.filter((a) => a.kind !== 'reference').length
      ? req.assets.filter((a) => a.kind !== 'reference').map((a) => `- assetId="${a.id}" ประเภท=${a.kind === 'logo' ? 'โลโก้' : 'รูปถ่าย'} ขนาด ${a.width}×${a.height}px (สัดส่วน ${(a.width / a.height).toFixed(2)})${a.name ? ` ชื่อ "${a.name}"` : ''}`)
      : ['- ไม่มี']),
    '',
    req.allowGeneratedBackground
      ? 'พื้นหลัง: เลือก kind="generated" ได้ถ้าเหมาะสม โดยเขียน imagePrompt ภาษาอังกฤษบรรยายภาพพื้นหลัง (ห้ามมีตัวอักษร คน หรือใบหน้า)'
      : 'พื้นหลัง: ใช้ได้เฉพาะ kind="solid" หรือ "gradient" (ไม่อนุญาตให้สร้างภาพ)',
  ];
  if (req.images?.length) {
    lines.push('', `แนบภาพไว้ ${req.images.length} ภาพ: ${req.images.map((i) => i.label).join(', ')}`);
  }
  return lines.join('\n');
}

/** พร้อมท์ฉบับเต็มสำหรับคัดลอกไปวางใน ChatGPT (รวมกฎ + งาน + โครงสร้าง JSON ที่ต้องตอบ) */
export function buildGptAssistedPrompt(req: LayoutPromptInput): string {
  const schema = JSON.stringify(z.toJSONSchema(AiLayoutResponseSchema));
  return [
    LAYOUT_SYSTEM_PROMPT,
    '',
    '===== งานที่ต้องออกแบบ =====',
    buildLayoutUserText({ ...req, allowGeneratedBackground: false, images: [] }),
    '',
    '===== รูปแบบคำตอบ =====',
    'ตอบเป็น JSON อย่างเดียวในโค้ดบล็อกเดียว (```json ... ```) ไม่ต้องอธิบายเพิ่ม',
    'ทุกฟิลด์ต้องมี ถ้าไม่ใช้ให้ใส่ null · พื้นหลังใช้ kind "solid" หรือ "gradient" เท่านั้น',
    'JSON Schema:',
    schema,
  ].join('\n');
}

export type GptReplyResult = { ok: true; data: AiLayoutResponse; fixed: number } | { ok: false; error: string };

/** แกะคำตอบจาก ChatGPT: ตัดโค้ดบล็อก/ข้อความรอบ ๆ เติมฟิลด์ที่ขาดเป็น null แล้วตรวจตาม schema จริง */
export function parseGptLayoutReply(text: string): GptReplyResult {
  let src = text.trim();
  const fence = src.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) src = fence[1]!.trim();
  const a = src.search(/[[{]/);
  const b = Math.max(src.lastIndexOf('}'), src.lastIndexOf(']'));
  if (a < 0 || b < a) return { ok: false, error: 'ไม่พบ JSON ในข้อความที่วาง — คัดลอกคำตอบของ ChatGPT ทั้งหมด (รวมโค้ดบล็อก) มาวาง' };
  let raw: unknown;
  try {
    raw = JSON.parse(src.slice(a, b + 1));
  } catch {
    return { ok: false, error: 'JSON ไม่สมบูรณ์ (อาจถูกตัดกลางคัน) — ให้ ChatGPT ตอบใหม่ หรือขอ "ตอบ JSON ให้ครบ"' };
  }
  let fixed = 0;
  const obj = (Array.isArray(raw) ? { variants: raw } : raw) as { variants?: unknown };
  const variants = Array.isArray(obj?.variants) ? obj.variants : obj && typeof obj === 'object' && 'elements' in obj ? [obj] : null;
  if (!variants) return { ok: false, error: 'คำตอบไม่มีรายการแบบ (variants)' };
  const keys = Object.keys(AiElementSchema.shape);
  for (const v of variants as Array<Record<string, unknown>>) {
    if (!v || typeof v !== 'object') continue;
    v.title ??= 'แบบจาก ChatGPT';
    v.concept ??= '';
    const bg = (v.background ?? {}) as Record<string, unknown>;
    if (bg.kind !== 'solid' && bg.kind !== 'gradient') {
      bg.kind = Array.isArray(bg.colors) && bg.colors.length > 1 ? 'gradient' : 'solid';
      fixed++;
    }
    if (!Array.isArray(bg.colors) || !bg.colors.length) bg.colors = ['#FFFFFF'];
    bg.angle ??= 90;
    bg.imagePrompt = null;
    v.background = bg;
    if (!Array.isArray(v.elements)) v.elements = [];
    for (const e of v.elements as Array<Record<string, unknown>>) {
      for (const k of keys)
        if (e[k] === undefined) {
          e[k] = k === 'rotation' ? 0 : null;
          fixed++;
        }
    }
  }
  const parsed = AiLayoutResponseSchema.safeParse({ variants });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `รูปแบบ JSON ไม่ตรงที่กำหนด (${issue?.path.join('.') ?? ''}: ${issue?.message ?? ''}) — ให้ ChatGPT ตอบตาม Schema ใหม่` };
  }
  if (!parsed.data.variants.length) return { ok: false, error: 'คำตอบไม่มีแบบป้ายเลย' };
  return { ok: true, data: parsed.data, fixed };
}
