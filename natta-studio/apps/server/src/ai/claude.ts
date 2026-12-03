import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import {
  AiLayoutResponseSchema,
  AiEditResponseSchema,
  type AiLayoutResponse,
  type AiEditResponse,
  type AiAssetInfo,
} from '@natta/shared';
import { HttpError } from '../http';

export interface AiImageInput {
  /** ภาพย่อ JPEG สำหรับให้ AI ดู */
  data: Buffer;
  label: string;
}

export interface LayoutRequest {
  prompt: string;
  widthMm: number;
  heightMm: number;
  colorTone: string;
  variants: number;
  requiredTexts: string[];
  assets: AiAssetInfo[];
  images: AiImageInput[];
  allowGeneratedBackground: boolean;
  allowExtraCopy: boolean;
}

export interface AiCallResult<T> {
  data: T;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

/** อินเทอร์เฟซของ AI ออกแบบ (แยกเพื่อเปลี่ยนผู้ให้บริการหรือทดสอบได้) */
export interface DesignAi {
  /** ผู้ให้บริการ ใช้คิดค่าใช้จ่ายและบันทึกการใช้งาน */
  readonly provider: 'anthropic' | 'openai';
  readonly model: string;
  generateLayouts(req: LayoutRequest): Promise<AiCallResult<AiLayoutResponse>>;
  editLayers(req: { instruction: string; summary: unknown; selectedIds: string[] }): Promise<AiCallResult<AiEditResponse>>;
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

export function buildLayoutUserText(req: LayoutRequest): string {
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
  if (req.images.length) {
    lines.push('', `แนบภาพไว้ ${req.images.length} ภาพ: ${req.images.map((i) => i.label).join(', ')}`);
  }
  return lines.join('\n');
}

/** ข้อความคำสั่งแก้ไขเลเยอร์ที่เลือก (ใช้ร่วมกันทุกผู้ให้บริการ) */
export function buildEditUserText(req: { instruction: string; summary: unknown; selectedIds: string[] }): string {
  return [
    'นี่คือข้อมูลงานออกแบบปัจจุบัน (JSON):',
    JSON.stringify(req.summary),
    '',
    `เลเยอร์ที่ผู้ใช้เลือกให้แก้: ${req.selectedIds.join(', ')}`,
    'แก้ไขเฉพาะเลเยอร์ที่เลือกเท่านั้น เลเยอร์อื่นห้ามแตะ ห้ามเปลี่ยนข้อความที่อยู่ใน requiredTexts',
    'ฟิลด์ที่ไม่เปลี่ยนให้ใส่ null',
    '',
    `คำสั่งจากผู้ใช้: ${req.instruction}`,
  ].join('\n');
}

export class ClaudeDesignAi implements DesignAi {
  readonly provider = 'anthropic' as const;
  private client: Anthropic;
  constructor(apiKey: string, readonly model: string) {
    this.client = new Anthropic({ apiKey, maxRetries: 2, timeout: 5 * 60_000 });
  }

  private async call<T>(schema: z.ZodType<T>, system: string, content: Anthropic.Beta.BetaContentBlockParam[], maxTokens: number): Promise<AiCallResult<T>> {
    const params = {
      model: this.model,
      max_tokens: maxTokens,
      thinking: { type: 'adaptive' as const },
      system,
      messages: [{ role: 'user' as const, content }],
      output_config: { effort: 'high' as const, format: betaZodOutputFormat(schema) },
    };
    let res;
    try {
      // fallback ฝั่งเซิร์ฟเวอร์: ถ้าโมเดลหลักปฏิเสธ จะให้โมเดลสำรองทำต่อในคำขอเดียวกัน
      res = await this.client.beta.messages.parse({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
    } catch (e) {
      if (e instanceof Anthropic.BadRequestError && /fallback/i.test(e.message)) {
        res = await this.client.beta.messages.parse(params);
      } else if (e instanceof Anthropic.AuthenticationError) {
        throw new HttpError(502, 'ANTHROPIC_API_KEY ไม่ถูกต้อง (ตั้งค่าที่ Backend)');
      } else if (e instanceof Anthropic.RateLimitError) {
        throw new HttpError(429, 'Claude API ถูกจำกัดอัตราการใช้งาน กรุณาลองใหม่ภายหลัง');
      } else if (e instanceof Anthropic.APIError) {
        throw new HttpError(502, `Claude API ผิดพลาด: ${e.message}`);
      } else throw e;
    }
    if (res.stop_reason === 'refusal') throw new HttpError(422, 'AI ปฏิเสธคำขอนี้ กรุณาปรับรายละเอียดงาน');
    if (res.stop_reason === 'max_tokens') throw new HttpError(502, 'AI ตอบยาวเกินกำหนด กรุณาลดจำนวนแบบแล้วลองใหม่');
    const parsed = res.parsed_output;
    const checked = schema.safeParse(parsed);
    if (!checked.success) throw new HttpError(502, 'AI ส่งข้อมูลเลย์เอาต์ไม่ตรง Schema กรุณาลองใหม่');
    return {
      data: checked.data,
      model: res.model,
      inputTokens: res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0),
      outputTokens: res.usage.output_tokens,
    };
  }

  async generateLayouts(req: LayoutRequest): Promise<AiCallResult<AiLayoutResponse>> {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    for (const img of req.images) {
      content.push({ type: 'text', text: `ภาพ: ${img.label}` });
      content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img.data.toString('base64') } });
    }
    content.push({ type: 'text', text: buildLayoutUserText(req) });
    const result = await this.call(AiLayoutResponseSchema, LAYOUT_SYSTEM_PROMPT, content, 32000);
    if (!result.data.variants.length) throw new HttpError(502, 'AI ไม่ได้ส่งแบบกลับมา');
    result.data.variants = result.data.variants.slice(0, Math.max(1, req.variants));
    return result;
  }

  async editLayers(req: { instruction: string; summary: unknown; selectedIds: string[] }): Promise<AiCallResult<AiEditResponse>> {
    return this.call(AiEditResponseSchema, LAYOUT_SYSTEM_PROMPT, [{ type: 'text', text: buildEditUserText(req) }], 16000);
  }
}
