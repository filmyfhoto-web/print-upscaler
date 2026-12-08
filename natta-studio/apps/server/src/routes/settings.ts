import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context';
import { requireAdmin, type AuthedRequest } from '../auth';
import { ah, HttpError } from '../http';
import { KEY_NAMES, deleteKey, effectiveConfig, keySources, loadAiOverrides, saveKey, saveValue, testKey, validateKey, type KeyName } from '../ai/settings';

/**
 * ตั้งค่า AI ในแอป (เฉพาะผู้ดูแลระบบ)
 * กฎ: ไม่ส่ง API Key ค่าเต็มกลับไปที่หน้าจอทุกกรณี — ตอบแค่แหล่งที่มา (ในแอป/Environment) และ 4 ตัวท้าย
 */
export function settingsRoutes(ctx: AppContext) {
  const r = Router();

  const snapshot = async () => {
    const ov = await loadAiOverrides(ctx.db, ctx.cfg);
    const eff = effectiveConfig(ctx.cfg, ov);
    return {
      keys: keySources(ctx.cfg, ov),
      choice: { imageProvider: ov.imageProvider ?? 'auto', layoutProvider: ov.layoutProvider ?? 'auto' },
      effective: { imageProvider: eff.imageProvider, layoutProvider: eff.layoutProvider },
      active: {
        layout: ctx.ai ? { provider: ctx.ai.provider, model: ctx.ai.model } : null,
        image: ctx.images ? { name: ctx.images.name, model: ctx.images.model } : null,
      },
      models: { openaiImage: ctx.cfg.openaiImageModel, openaiLayout: ctx.cfg.openaiLayoutModel, geminiImage: ctx.cfg.geminiImageModel, claude: ctx.cfg.claudeModel },
      limits: { dailyUsd: ctx.cfg.aiDailyLimitUsd, monthlyUsd: ctx.cfg.aiMonthlyLimitUsd, perUserDailyUsd: ctx.cfg.aiPerUserDailyLimitUsd },
    };
  };

  r.get(
    '/admin/ai-settings',
    ctx.auth,
    requireAdmin,
    ah(async (_req, res) => {
      res.json(await snapshot());
    }),
  );

  const keyField = z.string().max(400).nullable().optional();
  r.put(
    '/admin/ai-settings',
    ctx.auth,
    requireAdmin,
    ah(async (req: AuthedRequest, res) => {
      const body = z
        .object({
          keys: z.object({ openai: keyField, gemini: keyField, anthropic: keyField }).default({}),
          imageProvider: z.enum(['auto', 'openai', 'gemini', 'none']).optional(),
          layoutProvider: z.enum(['auto', 'openai', 'claude', 'none']).optional(),
        })
        .parse(req.body);
      const userId = req.user!.id;
      // ตรวจทุก Key ก่อนบันทึก (ผิดตัวเดียว ไม่บันทึกอะไรเลย)
      const toSave: Array<[KeyName, string]> = [];
      for (const n of KEY_NAMES) {
        const v = body.keys[n];
        if (typeof v === 'string' && v.trim()) toSave.push([n, validateKey(n, v)]);
      }
      for (const [n, k] of toSave) {
        await saveKey(ctx.db, ctx.cfg, n, k, userId);
        await ctx.audit(userId, 'ai.key.set', n);
      }
      for (const n of KEY_NAMES) {
        if (body.keys[n] === null) {
          await deleteKey(ctx.db, n);
          await ctx.audit(userId, 'ai.key.delete', n);
        }
      }
      if (body.imageProvider) await saveValue(ctx.db, 'image_provider', body.imageProvider === 'auto' ? null : body.imageProvider, userId);
      if (body.layoutProvider) await saveValue(ctx.db, 'layout_provider', body.layoutProvider === 'auto' ? null : body.layoutProvider, userId);
      await ctx.reloadAi();
      res.json(await snapshot());
    }),
  );

  r.post(
    '/admin/ai-settings/test',
    ctx.auth,
    requireAdmin,
    ah(async (req: AuthedRequest, res) => {
      const body = z.object({ name: z.enum(['openai', 'gemini', 'anthropic']), key: z.string().max(400).optional() }).parse(req.body);
      let key = body.key?.trim() ? validateKey(body.name, body.key) : '';
      if (!key) {
        const eff = effectiveConfig(ctx.cfg, await loadAiOverrides(ctx.db, ctx.cfg));
        key = { openai: eff.openaiApiKey, gemini: eff.geminiApiKey, anthropic: eff.anthropicApiKey }[body.name];
      }
      if (!key) throw new HttpError(400, 'ยังไม่มี Key ของผู้ให้บริการนี้ — วาง Key ในช่องก่อนกดทดสอบ');
      res.json(await testKey(body.name, key, ctx.cfg));
    }),
  );

  return r;
}
