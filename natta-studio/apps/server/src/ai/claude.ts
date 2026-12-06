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

// พร้อมท์ออกแบบเลย์เอาต์อยู่ใน shared (ใช้ร่วมกับโหมด GPT Assisted ฝั่งหน้าจอ)
export { LAYOUT_SYSTEM_PROMPT, buildLayoutUserText } from '@natta/shared';
import { LAYOUT_SYSTEM_PROMPT, buildLayoutUserText } from '@natta/shared';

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
