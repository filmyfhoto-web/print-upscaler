import { describe, expect, it } from 'vitest';
import type { AiLayoutResponse } from '@natta/shared';
import { OpenAiDesignAi } from '../src/ai/openai-design';
import { createDesignAi } from '../src/ai/design-ai';
import { loadConfig } from '../src/config';
import type { LayoutRequest } from '../src/ai/claude';

/**
 * ทดสอบ OpenAI layout provider โดยใช้ OpenAI SDK จริง แต่แทน fetch ด้วยคำตอบสำเร็จรูป (เฉพาะในไฟล์ทดสอบ)
 * ตรวจ: รูปแบบคำขอ (strict JSON schema, ภาพแนบ, ไม่เก็บข้อมูล), การอ่านผล, การจัดการข้อผิดพลาด
 */
const layout: AiLayoutResponse = {
  variants: [
    {
      title: 'แบบ A',
      concept: 'ทดสอบ',
      background: { kind: 'gradient', colors: ['#102A43', '#3F82C4'], angle: 90, imagePrompt: null },
      elements: [
        { kind: 'text', name: 'หัวเรื่อง', xPct: 5, yPct: 5, wPct: 90, hPct: 20, rotation: 0, text: 'ยินดีต้อนรับ', fontFamily: 'Kanit', fontWeight: 700, fontSizePctOfHeight: 12, textAlign: 'center', color: '#FFFFFF', gradientColors: null, strokes: null, shadow: true, curve: 0, assetId: null, mask: null, shape: null, strokeColor: null, strokeWidthPct: null, cornerRadiusPct: null },
      ],
    },
    { title: 'แบบ B', concept: 'เกิน', background: { kind: 'solid', colors: ['#FFFFFF'], angle: 0, imagePrompt: null }, elements: [] },
  ],
} as unknown as AiLayoutResponse;

function responseBody(over: Record<string, unknown> = {}, text = JSON.stringify(layout)) {
  return {
    id: 'resp_test', object: 'response', created_at: 1, status: 'completed', model: 'gpt-test-2026', error: null, incomplete_details: null,
    output: [{ type: 'message', id: 'msg_1', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] }],
    usage: { input_tokens: 1200, output_tokens: 800, total_tokens: 2000, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
    ...over,
  };
}

function fakeFetch(status: number, body: unknown, seen: { url?: string; body?: Record<string, unknown> } = {}): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    seen.url = String(url);
    seen.body = init?.body ? JSON.parse(String(init.body)) : undefined;
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

const req: LayoutRequest = {
  prompt: 'ป้ายต้อนรับ', widthMm: 2400, heightMm: 1200, colorTone: 'น้ำเงิน', variants: 1,
  requiredTexts: ['ยินดีต้อนรับ'], assets: [], images: [{ data: Buffer.from([0xff, 0xd8, 0xff]), label: 'โลโก้' }],
  allowGeneratedBackground: false, allowExtraCopy: false,
};

describe('OpenAI (GPT) layout provider', () => {
  it('sends a strict JSON-schema request with the image and parses the layout', async () => {
    const seen: { url?: string; body?: Record<string, unknown> } = {};
    const ai = new OpenAiDesignAi('sk-test', 'gpt-test', { fetch: fakeFetch(200, responseBody(), seen), baseURL: 'https://api.test/v1' });
    const r = await ai.generateLayouts(req);
    expect(seen.url).toBe('https://api.test/v1/responses');
    const b = seen.body!;
    expect(b.model).toBe('gpt-test');
    expect(b.store).toBe(false);
    expect((b.text as { format: { type: string; strict: boolean } }).format).toMatchObject({ type: 'json_schema', strict: true });
    const content = (b.input as Array<{ content: Array<{ type: string; image_url?: string; text?: string }> }>)[0]!.content;
    expect(content.some((c) => c.type === 'input_image' && c.image_url!.startsWith('data:image/jpeg;base64,'))).toBe(true);
    expect(content.at(-1)!.text).toContain('«ยินดีต้อนรับ»');
    expect(String(b.instructions)).toContain('ตรงตัวอักษรทุกตัว');
    expect(r.data.variants).toHaveLength(1); // ตัดตามจำนวนที่ขอ
    expect(r.data.variants[0]!.title).toBe('แบบ A');
    expect([r.model, r.inputTokens, r.outputTokens]).toEqual(['gpt-test-2026', 1200, 800]);
    expect(ai.provider).toBe('openai');
  });

  it('rejects output that does not match the schema', async () => {
    const ai = new OpenAiDesignAi('sk-test', 'gpt-test', { fetch: fakeFetch(200, responseBody({}, '{"variants":[{"title":1}]}')) });
    await expect(ai.generateLayouts(req)).rejects.toThrow();
  });

  it('maps truncated output, bad key and exhausted credit to clear Thai errors', async () => {
    const trunc = new OpenAiDesignAi('sk', 'm', { fetch: fakeFetch(200, responseBody({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }, '{"variants":')) });
    await expect(trunc.generateLayouts(req)).rejects.toThrow('ยาวเกินกำหนด');
    const bad = new OpenAiDesignAi('sk', 'm', { fetch: fakeFetch(401, { error: { message: 'Incorrect API key', type: 'invalid_request_error' } }) });
    await expect(bad.generateLayouts(req)).rejects.toThrow('OPENAI_API_KEY ไม่ถูกต้อง');
    const quota = new OpenAiDesignAi('sk', 'm', { fetch: fakeFetch(429, { error: { message: 'You exceeded your current quota, please check your plan and billing details.', type: 'insufficient_quota' } }) });
    await expect(quota.generateLayouts(req)).rejects.toThrow('เครดิตหมด');
  });
});

describe('layout provider selection', () => {
  const base = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;
  it('uses GPT when only an OpenAI key is set, Claude when an Anthropic key is set, and honours LAYOUT_PROVIDER', () => {
    expect(createDesignAi(loadConfig({ ...base, OPENAI_API_KEY: 'sk-x' }))?.provider).toBe('openai');
    expect(createDesignAi(loadConfig({ ...base, ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'sk-x' }))?.provider).toBe('anthropic');
    expect(createDesignAi(loadConfig({ ...base, ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'sk-x', LAYOUT_PROVIDER: 'openai' }))?.provider).toBe('openai');
    expect(createDesignAi(loadConfig({ ...base, OPENAI_API_KEY: 'sk-x', OPENAI_LAYOUT_MODEL: 'gpt-5.5' }))?.model).toBe('gpt-5.5');
    expect(createDesignAi(loadConfig(base))).toBeNull();
    expect(() => loadConfig({ ...base, LAYOUT_PROVIDER: 'bard' })).toThrow();
  });
});
