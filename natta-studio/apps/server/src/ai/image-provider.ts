import OpenAI, { toFile } from 'openai';
import type { Config } from '../config';
import { HttpError } from '../http';

/**
 * Image Provider ที่เปลี่ยนได้ (OpenAI / Gemini / ปิดใช้งาน)
 * ใช้สำหรับ: สร้างภาพพื้นหลังไม่มีข้อความ, แก้ไขภาพบางส่วน (inpaint)
 */
export interface ImageProvider {
  readonly name: string;
  readonly model: string;
  generate(input: { prompt: string; width: number; height: number }): Promise<Buffer>;
  edit(input: { image: Buffer; mask?: Buffer | null; prompt: string; width: number; height: number }): Promise<Buffer>;
  /** สร้างภาพจากคำสั่ง + ภาพอ้างอิงหลายภาพ (ไม่มีภาพ = generate) */
  compose(input: { prompt: string; images: Buffer[]; width: number; height: number }): Promise<Buffer>;
  /** สัดส่วนกว้าง/สูงของภาพที่ผู้ให้บริการจะสร้างจริงสำหรับงานขนาดนี้ (ใช้สั่งวางงานในแถบกลาง) */
  canvasAspect(width: number, height: number): number;
}

/** ข้อความกำกับทุกคำสั่งสร้างพื้นหลัง: ห้ามมีตัวอักษรในภาพ (ข้อความจริงอยู่บนเลเยอร์แยก) */
export const NO_TEXT_SUFFIX =
  ' Absolutely no text, no letters, no words, no numbers, no captions, no logos, no watermarks, no signatures. No people and no faces. Clean background artwork only, leave calm open space for typography to be added later.';

export function backgroundPrompt(userPrompt: string): string {
  return `${userPrompt.trim().replace(/\s+/g, ' ').slice(0, 1500)}.${NO_TEXT_SUFFIX}`;
}

export function pickOpenAiSize(w: number, h: number): '1024x1024' | '1536x1024' | '1024x1536' {
  const ar = w / h;
  if (ar > 1.2) return '1536x1024';
  if (ar < 1 / 1.2) return '1024x1536';
  return '1024x1024';
}

export class OpenAiImageProvider implements ImageProvider {
  readonly name = 'openai';
  private client: OpenAI;
  canvasAspect(width: number, height: number): number {
    const [w, h] = pickOpenAiSize(width, height).split('x').map(Number);
    return w! / h!;
  }
  constructor(apiKey: string, readonly model: string) {
    this.client = new OpenAI({ apiKey });
  }
  async generate({ prompt, width, height }: { prompt: string; width: number; height: number }): Promise<Buffer> {
    const res = await this.client.images.generate({
      model: this.model,
      prompt,
      size: pickOpenAiSize(width, height),
      quality: 'high',
      output_format: 'png',
      n: 1,
    });
    const b64 = res.data?.[0]?.b64_json;
    if (!b64) throw new HttpError(502, 'Image Provider ไม่ได้ส่งภาพกลับมา');
    return Buffer.from(b64, 'base64');
  }
  async edit({ image, mask, prompt, width, height }: { image: Buffer; mask?: Buffer | null; prompt: string; width: number; height: number }): Promise<Buffer> {
    const res = await this.client.images.edit({
      model: this.model,
      image: await toFile(image, 'image.png', { type: 'image/png' }),
      ...(mask ? { mask: await toFile(mask, 'mask.png', { type: 'image/png' }) } : {}),
      prompt,
      size: pickOpenAiSize(width, height),
      output_format: 'png',
      n: 1,
    });
    const b64 = res.data?.[0]?.b64_json;
    if (!b64) throw new HttpError(502, 'Image Provider ไม่ได้ส่งภาพกลับมา');
    return Buffer.from(b64, 'base64');
  }
  async compose({ prompt, images, width, height }: { prompt: string; images: Buffer[]; width: number; height: number }): Promise<Buffer> {
    if (!images.length) return this.generate({ prompt, width, height });
    const files = await Promise.all(images.map((b, i) => toFile(b, `ref-${i + 1}.png`, { type: 'image/png' })));
    const res = await this.client.images.edit({
      model: this.model,
      image: files,
      prompt,
      size: pickOpenAiSize(width, height),
      quality: 'high',
      output_format: 'png',
      n: 1,
    });
    const b64 = res.data?.[0]?.b64_json;
    if (!b64) throw new HttpError(502, 'Image Provider ไม่ได้ส่งภาพกลับมา');
    return Buffer.from(b64, 'base64');
  }
}

/** Google Gemini (ใช้ key เดียวกับระบบ print-upscaler เดิมได้) */
export class GeminiImageProvider implements ImageProvider {
  readonly name = 'gemini';
  constructor(private apiKey: string, readonly model: string) {}
  private async call(parts: unknown[], aspect: string): Promise<Buffer> {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: aspect } },
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data?: string }; inline_data?: { data?: string } }> } }>;
    };
    if (!res.ok) throw new HttpError(502, `Gemini: ${data.error?.message ?? res.status}`);
    for (const c of data.candidates ?? []) {
      for (const p of c.content?.parts ?? []) {
        const d = p.inlineData?.data ?? p.inline_data?.data;
        if (d) return Buffer.from(d, 'base64');
      }
    }
    throw new HttpError(502, 'Gemini ไม่ได้ส่งภาพกลับมา');
  }
  canvasAspect(width: number, height: number): number {
    const [a, b] = this.aspect(width, height).split(':').map(Number);
    return a! / b!;
  }
  private aspect(w: number, h: number): string {
    const ar = w / h;
    const opts: Array<[string, number]> = [['1:1', 1], ['3:2', 1.5], ['2:3', 2 / 3], ['4:3', 4 / 3], ['3:4', 0.75], ['16:9', 16 / 9], ['9:16', 9 / 16], ['21:9', 21 / 9]];
    return opts.reduce((best, o) => (Math.abs(Math.log(o[1] / ar)) < Math.abs(Math.log(best[1] / ar)) ? o : best))[0];
  }
  generate({ prompt, width, height }: { prompt: string; width: number; height: number }): Promise<Buffer> {
    return this.call([{ text: prompt }], this.aspect(width, height));
  }
  edit({ image, prompt, width, height }: { image: Buffer; prompt: string; width: number; height: number }): Promise<Buffer> {
    return this.call([{ text: prompt }, { inline_data: { mime_type: 'image/png', data: image.toString('base64') } }], this.aspect(width, height));
  }
  compose({ prompt, images, width, height }: { prompt: string; images: Buffer[]; width: number; height: number }): Promise<Buffer> {
    return this.call([{ text: prompt }, ...images.map((b) => ({ inline_data: { mime_type: 'image/png', data: b.toString('base64') } }))], this.aspect(width, height));
  }
}

export function createImageProvider(cfg: Config): ImageProvider | null {
  if (cfg.imageProvider === 'openai' && cfg.openaiApiKey) return new OpenAiImageProvider(cfg.openaiApiKey, cfg.openaiImageModel);
  if (cfg.imageProvider === 'gemini' && cfg.geminiApiKey) return new GeminiImageProvider(cfg.geminiApiKey, cfg.geminiImageModel);
  return null;
}
