import { loadConfig } from './config';
import { createPool, migrate } from './db';
import { createApp } from './app';
import { ensureAdmin } from './auth';
import { ClaudeDesignAi } from './ai/claude';
import { createImageProvider } from './ai/image-provider';

async function main() {
  const cfg = loadConfig();
  const db = createPool(cfg);
  const applied = await migrate(db, cfg.dbSchema);
  if (applied.length) console.log(`[natta] migrations: ${applied.join(', ')}`);
  if (await ensureAdmin(cfg, db)) console.log(`[natta] สร้างบัญชีผู้ดูแลระบบ "${cfg.adminUsername}" แล้ว`);

  const ai = cfg.anthropicApiKey ? new ClaudeDesignAi(cfg.anthropicApiKey, cfg.claudeModel) : null;
  const images = createImageProvider(cfg);
  console.log(`[natta] Claude: ${ai ? cfg.claudeModel : 'ยังไม่ตั้งค่า (ANTHROPIC_API_KEY)'}`);
  console.log(`[natta] Image provider: ${images ? `${images.name} (${images.model})` : 'ปิดใช้งาน'}`);

  const { app } = createApp({ cfg, db, ai, images });
  const server = app.listen(cfg.port, () => console.log(`[natta] API พร้อมใช้งานที่ http://localhost:${cfg.port}/api`));
  server.requestTimeout = 10 * 60_000;

  const shutdown = () => {
    server.close(() => db.end().then(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((e) => {
  console.error('[natta] เริ่มเซิร์ฟเวอร์ไม่สำเร็จ:', e);
  process.exit(1);
});
