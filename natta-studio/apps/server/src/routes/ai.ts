import { Router } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { z } from 'zod';
import {
  aiVariantToDocument,
  applyAiEdits,
  documentToAiSummary,
  DesignDocumentSchema,
  SIGN_REMOVE_TEXT_PROMPT,
  centerCropBox,
  signCanvasBand,
  layerEditPrompt,
  portraitOutfitPrompt,
  PORTRAIT_COLORIZE_PROMPT,
  portraitCutoutPrompt,
  pickKeyColor,
  keyAlpha,
  CutPathsSchema,
  type AiAssetInfo,
} from '@natta/shared';
import {
  applyOps,
  analyzeTextRegion,
  detectTextRegions,
  vectorizeImage,
  downscaleForAi,
  stitchTiles,
  encodeRaster,
  buildRasterPdf,
  writeTempIcc,
  readRgb,
  resizeRgbTo,
  blendKeep,
  mergeLumaChroma,
  isNearlyGrayscale,
  alphaFromKeyed,
  opaqueRatio,
  rgbToPng,
  composeCutout,
  type ImageOp,
} from '@natta/engine';
import fs from 'node:fs/promises';
import type { AppContext } from '../context';
import { ah, HttpError } from '../http';
import type { AuthedRequest } from '../auth';
import { loadAssetData, storeAsset } from './assets';
import { backgroundPrompt } from '../ai/image-provider';
import { outfitKeepMask } from '../ai/portrait';
import type { AiImageInput } from '../ai/claude';

const AiDesignBody = z.object({
  prompt: z.string().min(3, 'กรุณาพิมพ์รายละเอียดงาน').max(5000),
  widthMm: z.number().positive().max(20000),
  heightMm: z.number().positive().max(20000),
  dpi: z.number().int().min(72).max(1200),
  colorTone: z.string().max(200).default(''),
  variants: z.number().int().min(1).max(4).default(2),
  requiredTexts: z.array(z.string().max(500)).max(30).default([]),
  photos: z.array(z.string()).max(10).default([]),
  logos: z.array(z.string()).max(5).default([]),
  references: z.array(z.string()).max(5).default([]),
  sendPhotosToAi: z.boolean().default(false),
  allowGeneratedBackground: z.boolean().default(false),
  allowExtraCopy: z.boolean().default(false),
});

const ImageOpSchema: z.ZodType<ImageOp> = z.discriminatedUnion('op', [
  z.object({ op: z.literal('sharpen'), sigma: z.number().optional(), amount: z.number().optional() }),
  z.object({ op: z.literal('denoise'), strength: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional() }),
  z.object({ op: z.literal('adjust'), brightness: z.number().optional(), saturation: z.number().optional(), contrast: z.number().optional(), gamma: z.number().optional(), hue: z.number().optional() }),
  z.object({ op: z.literal('autoLevels') }),
  z.object({ op: z.literal('upscale'), factor: z.number().min(1).max(8) }),
  z.object({ op: z.literal('upscaleAi'), scale: z.number().min(1).max(16), strength: z.number().min(0).max(1).optional(), tune: z.object({ colour: z.boolean(), graphic: z.boolean(), jpeg: z.boolean(), descreen: z.boolean(), deblur: z.boolean(), print: z.boolean() }).partial().optional() }),
  z.object({ op: z.literal('eraseRegions'), rects: z.array(z.object({ x: z.number().min(0), y: z.number().min(0), width: z.number().positive(), height: z.number().positive() })).min(1).max(200) }),
  z.object({ op: z.literal('removeBackgroundAi') }),
  z.object({ op: z.literal('removeBackgroundColor'), tolerance: z.number().min(1).max(200).optional(), feather: z.number().min(0).max(10).optional() }),
  z.object({ op: z.literal('removeDust'), strength: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(), scratches: z.boolean().optional() }),
  z.object({ op: z.literal('whiteBalance'), strength: z.number().min(0).max(1).optional() }),
  z.object({ op: z.literal('smoothSkin'), strength: z.number().min(0).max(1).optional() }),
  z.object({
    op: z.literal('extendCanvas'),
    top: z.number().min(0), right: z.number().min(0), bottom: z.number().min(0), left: z.number().min(0),
    mode: z.enum(['mirror', 'edge', 'blur', 'color']),
    color: z.string().optional(),
  }),
]) as unknown as z.ZodType<ImageOp>;

export function aiRoutes(ctx: AppContext): Router {
  const r = Router();

  r.get(
    '/ai/status',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      res.json({
        layout: ctx.ai ? { configured: true, provider: ctx.ai.provider, model: ctx.ai.model } : { configured: false },
        // ชื่อเดิม (แอปรุ่นก่อน) — ค่าเดียวกับ layout
        claude: ctx.ai ? { configured: true, model: ctx.ai.model } : { configured: false },
        imageProvider: ctx.images ? { configured: true, name: ctx.images.name, model: ctx.images.model } : { configured: false },
        usage: await ctx.budget.summary(req.user!.id),
      });
    }),
  );

  // ---------- สร้างงานออกแบบด้วย AI ----------
  r.post(
    '/ai/design',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      if (!ctx.ai) throw new HttpError(503, 'ยังไม่ได้ตั้งค่า AI จัดเลย์เอาต์ที่ Backend (OPENAI_API_KEY หรือ ANTHROPIC_API_KEY) จึงใช้ AI ออกแบบไม่ได้');
      const body = AiDesignBody.parse(req.body);
      const userId = req.user!.id;

      // โหลดข้อมูลภาพที่อ้างถึง
      const assets: AiAssetInfo[] = [];
      const images: AiImageInput[] = [];
      const load = async (id: string, kind: AiAssetInfo['kind']) => {
        const a = await loadAssetData(ctx, id);
        if (!a.mime.startsWith('image/')) throw new HttpError(400, `ไฟล์ ${id} ไม่ใช่รูปภาพ`);
        assets.push({ id, kind, width: a.width ?? 1000, height: a.height ?? 1000 });
        const send = kind === 'reference' || kind === 'logo' || (kind === 'photo' && body.sendPhotosToAi);
        if (send && a.mime !== 'image/svg+xml') {
          const small = await downscaleForAi(a.data, kind === 'reference' ? 1280 : 768);
          images.push({ data: small.data, label: `${kind === 'reference' ? 'ภาพตัวอย่างงานออกแบบ (ใช้เป็นแนวทางสไตล์เท่านั้น)' : kind === 'logo' ? `โลโก้ assetId=${id}` : `รูปถ่าย assetId=${id}`}` });
        }
      };
      for (const id of body.photos) await load(id, 'photo');
      for (const id of body.logos) await load(id, 'logo');
      for (const id of body.references) await load(id, 'reference');

      // ประมาณค่าใช้จ่ายก่อนเรียก (ปัดขึ้น)
      const estInput = 4000 + images.length * 1800;
      const estOutput = 6000 + body.variants * 4000;
      const estImages = body.allowGeneratedBackground && ctx.images ? body.variants : 0;
      await ctx.budget.assertWithin(userId, ctx.budget.designCost(ctx.ai.provider, estInput, estOutput) + ctx.budget.imageCost(estImages));

      let result;
      try {
        result = await ctx.ai.generateLayouts({
          prompt: body.prompt,
          widthMm: body.widthMm,
          heightMm: body.heightMm,
          colorTone: body.colorTone,
          variants: body.variants,
          requiredTexts: body.requiredTexts,
          assets,
          images,
          allowGeneratedBackground: body.allowGeneratedBackground && !!ctx.images,
          allowExtraCopy: body.allowExtraCopy,
        });
      } catch (e) {
        await ctx.budget.record({ userId, provider: ctx.ai.provider, operation: 'design', model: ctx.ai.model, costUsd: 0, ok: false, detail: (e as Error).message });
        throw e;
      }
      const designCost = ctx.budget.designCost(ctx.ai.provider, result.inputTokens, result.outputTokens);
      await ctx.budget.record({ userId, provider: ctx.ai.provider, operation: 'design', model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens, costUsd: designCost, ok: true });

      const variants = [];
      for (const v of result.data.variants) {
        let bgAssetId: string | null = null;
        let bgSize: { width: number; height: number } | null = null;
        const extraWarnings: string[] = [];
        if (v.background.kind === 'generated' && body.allowGeneratedBackground && ctx.images && v.background.imagePrompt) {
          try {
            await ctx.budget.assertWithin(userId, ctx.budget.imageCost(1));
            const png = await ctx.images.generate({ prompt: backgroundPrompt(v.background.imagePrompt), width: body.widthMm, height: body.heightMm });
            const stored = await storeAsset(ctx, { data: png, kind: 'generated', name: `พื้นหลัง AI: ${v.title}`, ownerId: userId });
            bgAssetId = stored.id;
            bgSize = { width: stored.width ?? 1024, height: stored.height ?? 1024 };
            await ctx.budget.record({ userId, provider: ctx.images.name, operation: 'background', model: ctx.images.model, images: 1, costUsd: ctx.budget.imageCost(1), ok: true });
          } catch (e) {
            extraWarnings.push(`สร้างภาพพื้นหลังไม่สำเร็จ: ${(e as Error).message}`);
            await ctx.budget.record({ userId, provider: ctx.images.name, operation: 'background', model: ctx.images.model, costUsd: 0, ok: false, detail: (e as Error).message });
          }
        }
        const { document, report } = aiVariantToDocument(v, {
          name: v.title || 'งานออกแบบ AI',
          widthMm: body.widthMm,
          heightMm: body.heightMm,
          dpi: body.dpi,
          assets,
          requiredTexts: body.requiredTexts,
          generatedBackgroundAssetId: bgAssetId,
          generatedBackgroundSize: bgSize,
        });
        variants.push({ title: v.title, concept: v.concept, document, warnings: [...extraWarnings, ...report.warnings], restoredTexts: report.restoredTexts });
      }
      res.json({ variants, usage: { model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens, costUsd: designCost } });
    }),
  );

  // ---------- แก้ไขเฉพาะส่วนด้วย AI ----------
  r.post(
    '/ai/edit',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      if (!ctx.ai) throw new HttpError(503, 'ยังไม่ได้ตั้งค่า AI จัดเลย์เอาต์ที่ Backend (OPENAI_API_KEY หรือ ANTHROPIC_API_KEY)');
      const body = z
        .object({ document: DesignDocumentSchema, selectedIds: z.array(z.string()).min(1, 'กรุณาเลือกวัตถุที่ต้องการแก้'), instruction: z.string().min(2).max(2000) })
        .parse(req.body);
      const userId = req.user!.id;
      await ctx.budget.assertWithin(userId, ctx.budget.designCost(ctx.ai.provider, 8000, 6000));
      const summary = documentToAiSummary(body.document, body.selectedIds);
      let result;
      try {
        result = await ctx.ai.editLayers({ instruction: body.instruction, summary, selectedIds: body.selectedIds });
      } catch (e) {
        await ctx.budget.record({ userId, provider: ctx.ai.provider, operation: 'edit', model: ctx.ai.model, costUsd: 0, ok: false, detail: (e as Error).message });
        throw e;
      }
      const cost = ctx.budget.designCost(ctx.ai.provider, result.inputTokens, result.outputTokens);
      await ctx.budget.record({ userId, provider: ctx.ai.provider, operation: 'edit', model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens, costUsd: cost, ok: true });
      const applied = applyAiEdits(body.document, result.data, body.selectedIds);
      res.json({ document: applied.document, summary: result.data.summary, warnings: applied.warnings, usage: { costUsd: cost } });
    }),
  );

  // ---------- สร้างพื้นหลัง (ไม่มีข้อความ) ----------
  r.post(
    '/ai/background',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      if (!ctx.images) throw new HttpError(503, 'ยังไม่ได้ตั้งค่า Image Provider (OPENAI_API_KEY หรือ GEMINI_API_KEY) ที่ Backend');
      const body = z.object({ prompt: z.string().min(3).max(1500), widthMm: z.number().positive(), heightMm: z.number().positive() }).parse(req.body);
      const userId = req.user!.id;
      await ctx.budget.assertWithin(userId, ctx.budget.imageCost(1));
      let png: Buffer;
      try {
        png = await ctx.images.generate({ prompt: backgroundPrompt(body.prompt), width: body.widthMm, height: body.heightMm });
      } catch (e) {
        await ctx.budget.record({ userId, provider: ctx.images.name, operation: 'background', model: ctx.images.model, costUsd: 0, ok: false, detail: (e as Error).message });
        throw e instanceof HttpError ? e : new HttpError(502, `สร้างภาพไม่สำเร็จ: ${(e as Error).message}`);
      }
      await ctx.budget.record({ userId, provider: ctx.images.name, operation: 'background', model: ctx.images.model, images: 1, costUsd: ctx.budget.imageCost(1), ok: true });
      const asset = await storeAsset(ctx, { data: png, kind: 'generated', name: `พื้นหลัง AI: ${body.prompt.slice(0, 60)}`, ownerId: userId });
      res.status(201).json({ asset });
    }),
  );

  // ---------- ออกแบบป้ายเป็นภาพสมจริงด้วย AI (ในโปรแกรม ไม่ต้องคัดลอกไป ChatGPT) ----------
  const imageCall = async (userId: number, operation: string, images: number, fn: () => Promise<Buffer>): Promise<Buffer> => {
    if (!ctx.images) throw new HttpError(503, 'ยังไม่ได้ตั้งค่า Image Provider (OPENAI_API_KEY หรือ GEMINI_API_KEY) ที่ Backend — ใช้ปุ่ม "คัดลอก/เปิด ChatGPT" แทนได้ฟรี');
    await ctx.budget.assertWithin(userId, ctx.budget.imageCost(images));
    try {
      const out = await fn();
      await ctx.budget.record({ userId, provider: ctx.images.name, operation, model: ctx.images.model, images, costUsd: ctx.budget.imageCost(images), ok: true });
      return out;
    } catch (e) {
      await ctx.budget.record({ userId, provider: ctx.images.name, operation, model: ctx.images.model, costUsd: 0, ok: false, detail: (e as Error).message });
      throw e instanceof HttpError ? e : new HttpError(502, `AI สร้างภาพไม่สำเร็จ: ${(e as Error).message}`);
    }
  };
  /** ให้ผลลัพธ์ขนาดเท่าภาพต้นทาง (ครอปกลางเล็กน้อยถ้าสัดส่วนต่าง) — ตำแหน่งตัวอักษรจึงตรงกันเมื่อเทียบสองภาพ */
  /**
   * แก้ภาพด้วย AI โดยผลลัพธ์ขนาด/ตำแหน่งตรงกับภาพเดิมเสมอ (ใช้เทียบตำแหน่งตัวอักษร และแทนเลเยอร์เดิมได้พอดี)
   * ภาพยาว/สูงกว่าสัดส่วนที่ AI ทำได้ → ต่อขอบภาพ (คัดลอกขอบ) ให้เท่าสัดส่วนนั้นก่อนส่ง แล้วตัดกลับเฉพาะส่วนเดิม
   * แทนการปล่อยให้ AI ยืดหรือครอปภาพเอง
   */
  const editSameFrame = async (
    userId: number,
    operation: string,
    src: Buffer,
    prompt: string,
    opts: { mask?: Buffer; refs?: Buffer[] } = {},
  ): Promise<Buffer> => {
    const meta = await sharp(src).metadata();
    const W = meta.width ?? 1;
    const H = meta.height ?? 1;
    const ca = ctx.images?.canvasAspect(W, H) ?? W / H;
    let pad = { top: 0, bottom: 0, left: 0, right: 0 };
    if (Math.abs(Math.log(W / H / ca)) >= Math.log(1.12)) {
      if (W / H > ca) {
        const extra = Math.round(W / ca) - H;
        pad = { top: Math.floor(extra / 2), bottom: Math.ceil(extra / 2), left: 0, right: 0 };
      } else {
        const extra = Math.round(H * ca) - W;
        pad = { top: 0, bottom: 0, left: Math.floor(extra / 2), right: Math.ceil(extra / 2) };
      }
    }
    const PW = W + pad.left + pad.right;
    const PH = H + pad.top + pad.bottom;
    const input = await sharp(src).extend({ ...pad, extendWith: 'copy' }).png().toBuffer();
    const mask = opts.mask ? await sharp(opts.mask).ensureAlpha().extend({ ...pad, extendWith: 'copy' }).png().toBuffer() : null;
    const refs = opts.refs ?? [];
    const out = await imageCall(userId, operation, 1, () =>
      refs.length
        ? ctx.images!.compose({ prompt, images: [input, ...refs], width: PW, height: PH })
        : ctx.images!.edit({ image: input, mask, prompt, width: PW, height: PH }),
    );
    return sharp(await sharp(out).resize(PW, PH, { fit: 'fill' }).png().toBuffer()).extract({ left: pad.left, top: pad.top, width: W, height: H }).png().toBuffer();
  };

  // ---------- แต่งภาพบุคคลด้วย AI (เปลี่ยนชุด / ลงสี / ตัดสิ่งของ) — ใบหน้าเป็นพิกเซลเดิมเสมอ ----------
  r.post(
    '/ai/portrait',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const body = z
        .object({
          assetId: z.string(),
          task: z.enum(['outfit', 'colorize', 'cutout']),
          outfitId: z.string().max(80).optional(),
          /** ภาพชุดจริงของร้าน (ภาพอ้างอิง) */
          outfitAssetId: z.string().optional(),
          extra: z.string().max(800).default(''),
          subject: z.string().max(200).default(''),
          /** ผู้ใช้ต้องยืนยันส่งรูปลูกค้าให้ AI ทุกครั้ง */
          sendPhotosToAi: z.boolean().default(false),
        })
        .parse(req.body);
      if (!body.sendPhotosToAi) throw new HttpError(400, 'ต้องติ๊ก "ยินยอมส่งรูปนี้ให้ AI" ก่อน — รูปลูกค้าจะถูกส่งไปยังผู้ให้บริการ AI ของร้าน');
      if (!ctx.images) throw new HttpError(503, 'ยังไม่ได้เชื่อมต่อ AI สร้างภาพ — ผู้ดูแลใส่ OpenAI หรือ Gemini API Key ที่ "ตั้งค่า AI" (หรือใช้บรีฟ ChatGPT แทน)');
      const userId = req.user!.id;
      const src = await loadAssetData(ctx, body.assetId);
      if (!src.mime.startsWith('image/') || src.mime === 'image/svg+xml') throw new HttpError(400, 'รองรับเฉพาะภาพถ่าย (JPG/PNG/WebP)');
      // ทำงานที่ขนาดไม่เกิน 2048 px (ส่ง AI) แต่ส่วนที่ต้องคงเดิมใช้พิกเซลต้นฉบับขนาดนี้
      const base = await sharp(src.data, { limitInputPixels: false }).rotate().resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).png().toBuffer();
      const orig = await readRgb(base);
      const { width: W, height: H } = orig;
      const N = W * H;
      let out: Buffer;
      let name: string;
      const notes: string[] = [];

      if (body.task === 'outfit') {
        let prompt: string;
        const refs: Buffer[] = [];
        if (body.outfitAssetId) {
          const ref = await loadAssetData(ctx, body.outfitAssetId);
          if (!ref.mime.startsWith('image/') || ref.mime === 'image/svg+xml') throw new HttpError(400, 'ภาพชุดต้องเป็นภาพถ่าย/PNG');
          refs.push(await sharp(ref.data).rotate().resize(1536, 1536, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).png().toBuffer());
        }
        try {
          prompt = portraitOutfitPrompt({ outfitId: body.outfitId, extra: body.extra, hasReference: refs.length > 0 });
        } catch (e) {
          throw new HttpError(400, (e as Error).message);
        }
        const keep = await outfitKeepMask(orig);
        if (!keep) throw new HttpError(422, 'หาตำแหน่งศีรษะในภาพไม่เจอ — ใช้ภาพที่เห็นศีรษะและไหล่ชัดเจน (ระบบไม่เปลี่ยนชุดถ้าไม่แน่ใจว่าใบหน้าจะคงเดิม)');
        // mask สำหรับ AI: ทึบ = คงเดิม (ศีรษะ), โปร่งใส = ให้วาดชุดใหม่
        const maskRgba = Buffer.alloc(N * 4);
        for (let i = 0; i < N; i++) maskRgba[i * 4 + 3] = keep.mask[i]! > 0 ? 255 : 0;
        const mask = await sharp(maskRgba, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
        const ai = await editSameFrame(userId, 'portrait-outfit', base, prompt, { mask, refs });
        const aiRgb = await resizeRgbTo(ai, W, H);
        // วางพิกเซลต้นฉบับของศีรษะ/คอทับกลับ 100% (ไล่ผสมเฉพาะช่วงคอ)
        out = await rgbToPng(blendKeep(orig.data, aiRgb, keep.mask, N), W, H);
        name = 'เปลี่ยนชุดด้วย AI (ใบหน้าเดิม)';
        notes.push('ศีรษะ ใบหน้า และผมเหนือแนวคอเป็นพิกเซลต้นฉบับ 100% — ตรวจรอยต่อบริเวณคอเสื้อก่อนพิมพ์');
        if (refs.length) notes.push('ส่งภาพชุดจริงของร้านเป็นภาพอ้างอิงให้ AI แล้ว');
      } else if (body.task === 'colorize') {
        if (!isNearlyGrayscale(orig.data, N)) notes.push('ภาพนี้มีสีอยู่แล้ว — ผลจะเปลี่ยนเฉพาะโทนสี');
        const gray = await sharp(base).grayscale().png().toBuffer();
        const ai = await editSameFrame(userId, 'portrait-colorize', gray, PORTRAIT_COLORIZE_PROMPT);
        out = await rgbToPng(mergeLumaChroma(orig.data, await resizeRgbTo(ai, W, H), N), W, H);
        name = 'ลงสีด้วย AI';
        notes.push('ความสว่างและรายละเอียดทั้งหมดมาจากภาพเดิม AI เติมเฉพาะสี — สีเป็นการคาดเดา ไม่ใช่สีจริงในอดีต');
      } else {
        const key = pickKeyColor(orig.data);
        const ai = await editSameFrame(userId, 'portrait-cutout', base, portraitCutoutPrompt(key, body.subject));
        const alpha = await alphaFromKeyed(await resizeRgbTo(ai, W, H), W, H, (r, g, b) => keyAlpha(r, g, b, key.rgb));
        const ratio = opaqueRatio(alpha);
        if (ratio < 0.01 || ratio > 0.98) throw new HttpError(422, 'AI หาขอบวัตถุไม่ได้ — ลองพิมพ์ชื่อสิ่งของให้ชัดขึ้น หรือใช้ภาพที่วัตถุเด่นกว่าฉาก');
        const rgba = await composeCutout(orig.data, alpha, W, H);
        out = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
        name = 'ตัดสิ่งของด้วย AI';
        notes.push('พิกเซลของวัตถุเป็นต้นฉบับ AI ใช้หาขอบเท่านั้น — ตรวจขอบก่อนใช้งาน');
      }
      const asset = await storeAsset(ctx, { data: out, kind: 'image', name, ownerId: userId });
      res.status(201).json({ asset, notes });
    }),
  );

  r.post(
    '/ai/sign-design',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const body = z
        .object({
          prompt: z.string().min(20).max(8000),
          widthMm: z.number().positive(),
          heightMm: z.number().positive(),
          referenceAssetIds: z.array(z.string()).max(8).default([]),
          /** ส่งรูปอ้างอิงให้ AI (ผู้ใช้ติ๊กเอง ค่าเริ่มต้นไม่ส่ง) */
          sendReferences: z.boolean().default(false),
        })
        .parse(req.body);
      const userId = req.user!.id;
      const refs: Buffer[] = [];
      if (body.sendReferences) {
        for (const id of body.referenceAssetIds) {
          const a = await loadAssetData(ctx, id);
          if (!a.mime.startsWith('image/') || a.mime === 'image/svg+xml') continue;
          refs.push(await sharp(a.data).rotate().resize(1536, 1536, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#FFFFFF' }).png().toBuffer());
        }
      }
      // ภาพ AI มีแค่สัดส่วนมาตรฐาน → สั่งวางงานในแถบกลางที่สัดส่วนเท่าป้าย แล้วครอปแถบนั้น (ตัวอักษรไม่หลุดขอบ)
      const target = body.widthMm / body.heightMm;
      const band = signCanvasBand(ctx.images?.canvasAspect(body.widthMm, body.heightMm) ?? target, target);
      const prompt = band.instruction ? `${body.prompt}\n\n${band.instruction}` : body.prompt;
      const out = await imageCall(userId, 'sign-design', 1, () => ctx.images!.compose({ prompt, images: refs, width: body.widthMm, height: body.heightMm }));
      const meta = await sharp(out).metadata();
      const png = await sharp(out).extract(centerCropBox(meta.width ?? 1, meta.height ?? 1, target)).png().toBuffer();
      const asset = await storeAsset(ctx, { data: png, kind: 'generated', name: 'แบบป้าย AI', ownerId: userId });
      res.status(201).json({ asset, referencesSent: refs.length });
    }),
  );

  r.post(
    '/ai/remove-text',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const body = z.object({ assetId: z.string() }).parse(req.body);
      const userId = req.user!.id;
      const src = await loadAssetData(ctx, body.assetId);
      const out = await editSameFrame(userId, 'remove-text', src.data, SIGN_REMOVE_TEXT_PROMPT);
      const asset = await storeAsset(ctx, { data: out, kind: 'generated', name: 'ฉากหลัง AI (ลบตัวอักษร)', ownerId: userId });
      res.status(201).json({ asset });
    }),
  );

  r.post(
    '/ai/layer-edit',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const body = z.object({ assetId: z.string(), prompt: z.string().min(2).max(1500), preserveOriginal: z.boolean().default(false), kind: z.enum(['background', 'element']).default('background') }).parse(req.body);
      if (body.preserveOriginal) throw new HttpError(409, 'ภาพนี้ตั้งเป็น "รักษาภาพบุคคลต้นฉบับ" จึงไม่อนุญาตให้ AI วาดใหม่ (กฎของร้าน: ไม่สร้างใบหน้าคนจริงใหม่)');
      const userId = req.user!.id;
      const src = await loadAssetData(ctx, body.assetId);
      const out = await editSameFrame(userId, 'layer-edit', src.data, layerEditPrompt(body.prompt, body.kind));
      const asset = await storeAsset(ctx, { data: out, kind: 'generated', name: `AI ปรับ: ${body.prompt.slice(0, 50)}`, ownerId: userId });
      res.status(201).json({ asset });
    }),
  );

  // ---------- แก้ภาพบางส่วน / ขยายฉากหลังด้วย AI ----------
  r.post(
    '/ai/image-edit',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      if (!ctx.images) throw new HttpError(503, 'ยังไม่ได้ตั้งค่า Image Provider ที่ Backend');
      const body = z
        .object({
          assetId: z.string(),
          mode: z.enum(['inpaint', 'outpaint']),
          prompt: z.string().max(1500).default(''),
          /** PNG data URL: พื้นที่โปร่งใส = ส่วนที่ให้ AI แก้ */
          mask: z.string().regex(/^data:image\/png;base64,/).optional(),
          extend: z.object({ top: z.number().min(0), right: z.number().min(0), bottom: z.number().min(0), left: z.number().min(0) }).optional(),
          preserveOriginal: z.boolean().default(false),
        })
        .parse(req.body);
      if (body.preserveOriginal && body.mode === 'inpaint') {
        throw new HttpError(409, 'ภาพนี้ตั้งเป็น "รักษาภาพบุคคลต้นฉบับ" จึงไม่อนุญาตให้ AI แก้ไขเนื้อภาพ (ใช้การขยายฉากหลังแบบ outpaint หรือเครื่องมือปรับภาพแบบไม่ใช้ AI แทน)');
      }
      const userId = req.user!.id;
      await ctx.budget.assertWithin(userId, ctx.budget.imageCost(1));
      const src = await loadAssetData(ctx, body.assetId);
      const meta = await sharp(src.data).metadata();
      const W = meta.width ?? 0;
      const H = meta.height ?? 0;
      let result: Buffer;
      try {
        if (body.mode === 'inpaint') {
          if (!body.mask) throw new HttpError(400, 'กรุณาระบุพื้นที่ที่ต้องการแก้ไข');
          const maskBuf = await sharp(Buffer.from(body.mask.split(',')[1]!, 'base64')).resize(W, H, { fit: 'fill' }).png().toBuffer();
          const png = await sharp(src.data).png().toBuffer();
          const out = await ctx.images.edit({ image: png, mask: maskBuf, prompt: `${body.prompt}. Do not add any text or letters.`, width: W, height: H });
          const aiFull = await sharp(out).resize(W, H, { fit: 'fill' }).png().toBuffer();
          // คงพิกเซลต้นฉบับทุกจุดนอกพื้นที่ที่ระบาย (mask ทึบ = คงเดิม, โปร่งใส = ให้ AI แก้)
          // ใช้บัฟเฟอร์ raw ชัดเจน (removeAlpha + joinChannel ใน pipeline เดียวกันจะทิ้ง alpha ที่ต่อเข้าไป)
          const keepAlpha = await sharp(maskBuf).ensureAlpha().extractChannel(3).raw().toBuffer();
          const rgb = await sharp(src.data).resize(W, H, { fit: 'fill' }).removeAlpha().raw().toBuffer();
          const keepRaw = Buffer.alloc(W * H * 4);
          for (let i = 0; i < W * H; i++) {
            keepRaw[i * 4] = rgb[i * 3]!;
            keepRaw[i * 4 + 1] = rgb[i * 3 + 1]!;
            keepRaw[i * 4 + 2] = rgb[i * 3 + 2]!;
            keepRaw[i * 4 + 3] = keepAlpha[i]!;
          }
          result = await sharp(aiFull).composite([{ input: keepRaw, raw: { width: W, height: H, channels: 4 }, left: 0, top: 0 }]).png().toBuffer();
        } else {
          const ext = body.extend ?? { top: 0, right: 0, bottom: 0, left: 0 };
          const NW = Math.round(W + ext.left + ext.right);
          const NH = Math.round(H + ext.top + ext.bottom);
          if (NW <= W && NH <= H) throw new HttpError(400, 'กรุณาระบุระยะที่ต้องการขยาย');
          // ส่งภาพย่อพร้อมขอบโปร่งใสให้ AI เติมฉากหลัง
          const scale = Math.min(1, 1536 / Math.max(NW, NH));
          const sw = Math.max(1, Math.round(W * scale));
          const sh = Math.max(1, Math.round(H * scale));
          const padded = await sharp(await sharp(src.data).resize(sw, sh).png().toBuffer())
            .extend({
              top: Math.round(ext.top * scale), bottom: Math.round(ext.bottom * scale),
              left: Math.round(ext.left * scale), right: Math.round(ext.right * scale),
              background: { r: 0, g: 0, b: 0, alpha: 0 },
            })
            .png()
            .toBuffer();
          const out = await ctx.images.edit({ image: padded, mask: padded, prompt: `Extend the background of this photo seamlessly into the transparent area. ${body.prompt}. Keep the original content unchanged. No text.`, width: NW, height: NH });
          // วางพิกเซลต้นฉบับความละเอียดเต็มกลับทับตรงกลาง → บุคคล/ใบหน้าเป็นของจริง 100%
          const bg = await sharp(out).resize(NW, NH, { fit: 'fill' }).png().toBuffer();
          result = await sharp(bg).composite([{ input: await sharp(src.data).png().toBuffer(), left: Math.round(ext.left), top: Math.round(ext.top) }]).png().toBuffer();
        }
      } catch (e) {
        await ctx.budget.record({ userId, provider: ctx.images.name, operation: body.mode, model: ctx.images.model, costUsd: 0, ok: false, detail: (e as Error).message });
        throw e instanceof HttpError ? e : new HttpError(502, `แก้ไขภาพไม่สำเร็จ: ${(e as Error).message}`);
      }
      await ctx.budget.record({ userId, provider: ctx.images.name, operation: body.mode, model: ctx.images.model, images: 1, costUsd: ctx.budget.imageCost(1), ok: true });
      const asset = await storeAsset(ctx, { data: result, kind: 'image', name: `AI ${body.mode}`, ownerId: userId });
      res.status(201).json({ asset });
    }),
  );

  // ---------- ปรับแต่งภาพแบบไม่ใช้ AI ----------
  r.post(
    '/image/process',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const body = z.object({ assetId: z.string(), ops: z.array(ImageOpSchema).min(1).max(10), name: z.string().max(200).optional() }).parse(req.body);
      const src = await loadAssetData(ctx, body.assetId);
      if (src.mime === 'image/svg+xml') throw new HttpError(400, 'ภาพ SVG เป็นเวกเตอร์ ไม่ต้องปรับความละเอียด');
      const out = await applyOps(src.data, body.ops);
      const asset = await storeAsset(ctx, { data: out.data, kind: 'image', name: body.name ?? `ปรับภาพ (${body.ops.map((o) => o.op).join('+')})`, ownerId: req.user!.id });
      res.status(201).json({ asset });
    }),
  );

  // ---------- อ่านข้อความในภาพ (OCR ในเครื่อง ไม่มีค่าใช้จ่าย) สำหรับแทนด้วยตัวอักษรจริง ----------
  r.post(
    '/image/text',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const body = z
        .object({ assetId: z.string(), rect: z.object({ x: z.number().min(0), y: z.number().min(0), width: z.number().positive(), height: z.number().positive() }).optional() })
        .parse(req.body);
      const src = await loadAssetData(ctx, body.assetId);
      if (src.mime === 'image/svg+xml') throw new HttpError(400, 'ภาพ SVG เป็นเวกเตอร์ แก้ข้อความได้โดยตรง');
      try {
        const regions = body.rect ? [await analyzeTextRegion(src.data, body.rect)] : await detectTextRegions(src.data);
        res.json({ regions });
      } catch (e) {
        throw new HttpError(500, `อ่านข้อความในภาพไม่สำเร็จ: ${(e as Error).message}`);
      }
    }),
  );

  // ---------- แปลงภาพเป็นเวกเตอร์ SVG (ลากเส้นในเครื่องเซิร์ฟเวอร์ ไม่มีค่าใช้จ่าย ไม่ส่งภาพออกภายนอก) ----------
  r.post(
    '/image/vectorize',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const body = z
        .object({
          assetId: z.string(),
          colors: z.number().int().min(0).max(16).default(0),
          detail: z.enum(['low', 'medium', 'high']).default('medium'),
          removeBackground: z.boolean().default(false),
          aiPrep: z.boolean().default(true),
        })
        .parse(req.body);
      if (body.colors === 1) throw new HttpError(400, 'จำนวนสีต้องเป็น 0 (อัตโนมัติ) หรือ 2–16');
      const src = await loadAssetData(ctx, body.assetId);
      if (src.mime === 'image/svg+xml') throw new HttpError(400, 'ภาพนี้เป็นเวกเตอร์ (SVG) อยู่แล้ว');
      try {
        res.json(await vectorizeImage(src.data, body));
      } catch (e) {
        throw new HttpError(500, `แปลงเวกเตอร์ไม่สำเร็จ: ${(e as Error).message}`);
      }
    }),
  );

  // ---------- ส่งออกไฟล์โรงพิมพ์ (สำหรับโหมดเว็บ — แอปเดสก์ท็อปทำในเครื่อง) ----------
  // fieldSize 16 MB: meta รวมเส้นไดคัทเวกเตอร์
  const tileUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 128 * 1024 * 1024, files: 600, fieldSize: 16 * 1024 * 1024 } });
  r.post(
    '/print/export',
    ctx.auth,
    tileUpload.any(),
    ah(async (req: AuthedRequest, res) => {
      const meta = z
        .object({
          width: z.number().int().positive().max(100_000),
          height: z.number().int().positive().max(100_000),
          format: z.enum(['png', 'jpg', 'tiff', 'pdf']),
          dpi: z.number().int().min(72).max(1200),
          colorMode: z.enum(['rgb', 'cmyk']),
          transparent: z.boolean().default(false),
          jpegQuality: z.number().int().min(50).max(100).default(95),
          iccAssetId: z.string().nullable().default(null),
          pdf: z.object({ trimWidthMm: z.number(), trimHeightMm: z.number(), bleedMm: z.number(), cropMarks: z.boolean(), title: z.string(), slug: z.string().optional(), cutPaths: CutPathsSchema.optional() }).optional(),
          tiles: z.array(z.object({ field: z.string(), x: z.number().int().min(0), y: z.number().int().min(0) })),
        })
        .parse(JSON.parse(String(req.body.meta ?? '{}')));
      const files = (req.files as Express.Multer.File[]) ?? [];
      const tiles = meta.tiles.map((t) => {
        const f = files.find((x) => x.fieldname === t.field);
        if (!f) throw new HttpError(400, `ไม่พบชิ้นภาพ ${t.field}`);
        return { x: t.x, y: t.y, data: f.buffer };
      });
      const stitched = await stitchTiles({ width: meta.width, height: meta.height, tiles, transparent: meta.transparent && meta.format === 'png' });
      let iccPath: string | null = null;
      try {
        if (meta.iccAssetId) {
          const icc = await loadAssetData(ctx, meta.iccAssetId);
          iccPath = await writeTempIcc(icc.data);
        }
        if (meta.format === 'pdf') {
          if (!meta.pdf) throw new HttpError(400, 'ไม่มีข้อมูลขนาดสำหรับ PDF');
          const img = await encodeRaster(stitched, { format: 'jpg', dpi: meta.dpi, colorMode: meta.colorMode, jpegQuality: meta.jpegQuality, iccProfilePath: iccPath });
          const pdf = await buildRasterPdf({ image: img.data, ...meta.pdf });
          res.setHeader('Content-Type', 'application/pdf');
          res.send(pdf);
          return;
        }
        const enc = await encodeRaster(stitched, { format: meta.format, dpi: meta.dpi, colorMode: meta.colorMode, jpegQuality: meta.jpegQuality, iccProfilePath: iccPath, transparent: meta.transparent });
        res.setHeader('Content-Type', enc.mime);
        res.setHeader('X-Color-Space', enc.colorSpace);
        res.send(enc.data);
      } finally {
        if (iccPath) await fs.unlink(iccPath).catch(() => undefined);
      }
    }),
  );

  return r;
}
