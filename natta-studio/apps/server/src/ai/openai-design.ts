import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import type { z } from 'zod';
import { AiLayoutResponseSchema, AiEditResponseSchema, type AiLayoutResponse, type AiEditResponse } from '@natta/shared';
import { HttpError } from '../http';
import { LAYOUT_SYSTEM_PROMPT, buildLayoutUserText, buildEditUserText, type AiCallResult, type DesignAi, type LayoutRequest } from './claude';

type InputContent = OpenAI.Responses.ResponseInputText | OpenAI.Responses.ResponseInputImage;

/**
 * AI จัดเลย์เอาต์ด้วย OpenAI (GPT) ผ่าน Responses API + Structured Outputs (strict JSON Schema)
 * ใช้ system prompt / schema / การตรวจข้อความลูกค้าชุดเดียวกับ Claude ทุกประการ
 */
export class OpenAiDesignAi implements DesignAi {
  readonly provider = 'openai' as const;
  private client: OpenAI;
  constructor(apiKey: string, readonly model: string, opts: { fetch?: typeof fetch; baseURL?: string } = {}) {
    this.client = new OpenAI({ apiKey, maxRetries: 2, timeout: 5 * 60_000, ...(opts.fetch ? { fetch: opts.fetch } : {}), ...(opts.baseURL ? { baseURL: opts.baseURL } : {}) });
  }

  private async call<T>(schema: z.ZodType<T>, name: string, content: InputContent[], maxTokens: number): Promise<AiCallResult<T>> {
    let res;
    try {
      res = await this.client.responses.parse({
        model: this.model,
        instructions: LAYOUT_SYSTEM_PROMPT,
        input: [{ role: 'user', content }],
        text: { format: zodTextFormat(schema as never, name) },
        max_output_tokens: maxTokens,
        store: false,
      });
    } catch (e) {
      if (e instanceof OpenAI.AuthenticationError) throw new HttpError(502, 'OPENAI_API_KEY ไม่ถูกต้อง (ตั้งค่าที่ Backend)');
      if (e instanceof OpenAI.RateLimitError) {
        const quota = /quota|billing/i.test(e.message);
        throw new HttpError(429, quota ? 'บัญชี OpenAI API เครดิตหมดหรือยังไม่ได้เติมเงิน (platform.openai.com → Billing)' : 'OpenAI API ถูกจำกัดอัตราการใช้งาน กรุณาลองใหม่ภายหลัง');
      }
      if (e instanceof OpenAI.NotFoundError) throw new HttpError(502, `บัญชีนี้ใช้โมเดล "${this.model}" ไม่ได้ (ตั้ง OPENAI_LAYOUT_MODEL ใหม่)`);
      if (e instanceof OpenAI.APIError) throw new HttpError(502, `OpenAI API ผิดพลาด: ${e.message}`);
      throw e;
    }
    if (res.status === 'incomplete') {
      const reason = res.incomplete_details?.reason;
      if (reason === 'max_output_tokens') throw new HttpError(502, 'AI ตอบยาวเกินกำหนด กรุณาลดจำนวนแบบแล้วลองใหม่');
      if (reason === 'content_filter') throw new HttpError(422, 'AI ปฏิเสธคำขอนี้ กรุณาปรับรายละเอียดงาน');
      throw new HttpError(502, `AI ตอบไม่ครบ (${reason ?? 'ไม่ทราบสาเหตุ'})`);
    }
    const refused = res.output.some((o) => o.type === 'message' && o.content.some((c) => c.type === 'refusal'));
    if (refused) throw new HttpError(422, 'AI ปฏิเสธคำขอนี้ กรุณาปรับรายละเอียดงาน');
    // ตรวจซ้ำด้วย zod เสมอ (ไม่เชื่อผลจากภายนอกโดยตรง)
    const checked = schema.safeParse(res.output_parsed);
    if (!checked.success) throw new HttpError(502, 'AI ส่งข้อมูลเลย์เอาต์ไม่ตรง Schema กรุณาลองใหม่');
    return {
      data: checked.data,
      model: res.model,
      inputTokens: res.usage?.input_tokens ?? 0,
      outputTokens: res.usage?.output_tokens ?? 0,
    };
  }

  async generateLayouts(req: LayoutRequest): Promise<AiCallResult<AiLayoutResponse>> {
    const content: InputContent[] = [];
    for (const img of req.images) {
      content.push({ type: 'input_text', text: `ภาพ: ${img.label}` });
      content.push({ type: 'input_image', image_url: `data:image/jpeg;base64,${img.data.toString('base64')}`, detail: 'auto' });
    }
    content.push({ type: 'input_text', text: buildLayoutUserText(req) });
    const result = await this.call(AiLayoutResponseSchema, 'natta_layout', content, 32000);
    if (!result.data.variants.length) throw new HttpError(502, 'AI ไม่ได้ส่งแบบกลับมา');
    result.data.variants = result.data.variants.slice(0, Math.max(1, req.variants));
    return result;
  }

  async editLayers(req: { instruction: string; summary: unknown; selectedIds: string[] }): Promise<AiCallResult<AiEditResponse>> {
    return this.call(AiEditResponseSchema, 'natta_edit', [{ type: 'input_text', text: buildEditUserText(req) }], 16000);
  }
}
