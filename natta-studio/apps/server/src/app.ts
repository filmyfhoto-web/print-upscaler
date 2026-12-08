import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import type { Config } from './config';
import type { Db } from './db';
import type { AppContext } from './context';
import { requireAuth } from './auth';
import { errorHandler } from './http';
import { API_LEVEL } from '@natta/shared';
import { authRoutes } from './routes/auth';
import { assetRoutes } from './routes/assets';
import { projectRoutes } from './routes/projects';
import { aiRoutes } from './routes/ai';
import { settingsRoutes } from './routes/settings';
import { effectiveConfig, loadAiOverrides } from './ai/settings';
import { createDesignAi } from './ai/design-ai';
import { createImageProvider } from './ai/image-provider';
import { AiBudget } from './ai/budget';
import type { DesignAi } from './ai/claude';
import type { ImageProvider } from './ai/image-provider';

export interface AppDeps {
  cfg: Config;
  db: Db;
  ai: DesignAi | null;
  images: ImageProvider | null;
}

export function createApp(deps: AppDeps) {
  const { cfg, db } = deps;
  const ctx: AppContext = {
    cfg,
    db,
    ai: deps.ai,
    images: deps.images,
    auth: requireAuth(cfg, db),
    budget: new AiBudget(db, cfg),
    async audit(userId, action, target = '') {
      await db.query('INSERT INTO audit_log (user_id, action, target) VALUES ($1,$2,$3)', [userId, action, target]).catch(() => undefined);
    },
    async reloadAi() {
      const eff = effectiveConfig(cfg, await loadAiOverrides(db, cfg));
      ctx.ai = createDesignAi(eff);
      ctx.images = createImageProvider(eff);
    },
  };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  // แอปเดสก์ท็อป (Electron, origin file:// หรือ null) และ dev server ต้องเรียกได้
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || origin === 'null' || origin.startsWith('file://')) return cb(null, true);
        if (cfg.corsOrigins.includes('*') || cfg.corsOrigins.includes(origin)) return cb(null, true);
        if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return cb(null, true);
        cb(null, false);
      },
      exposedHeaders: ['X-Color-Space'],
    }),
  );
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', async (_req, res) => {
    let dbOk = false;
    try {
      await db.query('SELECT 1');
      dbOk = true;
    } catch {
      dbOk = false;
    }
    res.status(dbOk ? 200 : 503).json({
      ok: dbOk,
      service: 'natta-ai-design-studio',
      version: '0.1.0',
      apiLevel: API_LEVEL,
      // Render ใส่ RENDER_GIT_COMMIT ให้อัตโนมัติ — ใช้ดูว่า Deploy รุ่นไหนอยู่
      commit: (process.env.RENDER_GIT_COMMIT ?? process.env.GIT_COMMIT ?? '').slice(0, 7) || undefined,
    });
  });

  // Feature Flags ของโมดูล (ไม่ต้องเข้าสู่ระบบ — ไม่มีข้อมูลลับ)
  app.get('/api/features', (_req, res) => {
    res.json({ disabledModules: cfg.disabledModules });
  });

  app.use('/api', authRoutes(ctx));
  app.use('/api', assetRoutes(ctx));
  app.use('/api', projectRoutes(ctx));
  app.use('/api', aiRoutes(ctx));
  app.use('/api', settingsRoutes(ctx));
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'ไม่พบ API นี้', code: 'api_not_found', apiLevel: API_LEVEL });
  });
  app.use(errorHandler);
  return { app, ctx };
}
