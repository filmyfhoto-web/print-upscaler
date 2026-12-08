import { loadConfig } from './config';
import { createPool, migrate } from './db';
import { createApp } from './app';
import { ensureAdmin, resetAdminPassword } from './auth';
import { ensureMattingModel, ensureOcrData, ensureUpscaleModel } from '@natta/engine';
import { createDesignAi } from './ai/design-ai';
import { createImageProvider } from './ai/image-provider';

async function main() {
  const cfg = loadConfig();
  const db = createPool(cfg);
  const applied = await migrate(db, cfg.dbSchema);
  if (applied.length) console.log(`[natta] migrations: ${applied.join(', ')}`);
  if (await ensureAdmin(cfg, db)) console.log(`[natta] สร้างบัญชีผู้ดูแลระบบ "${cfg.adminUsername}" แล้ว`);
  if (await resetAdminPassword(cfg, db)) {
    console.warn(`[natta] ตั้งรหัสผ่านของ "${cfg.adminUsername}" ใหม่จาก ADMIN_PASSWORD แล้ว (รหัสผ่านยาว ${[...cfg.adminPassword].length} ตัวอักษร) — เข้าสู่ระบบได้แล้วให้ลบ ADMIN_RESET_PASSWORD ออกจาก Environment`);
  }

  // โมเดลตัดฉาก (รันในเครื่อง) — เตรียมไว้เบื้องหลัง ไม่ให้การเปิดเซิร์ฟเวอร์ต้องรอ
  ensureMattingModel()
    .then((p) => console.log(`[natta] ตัดฉากด้วย AI (MODNet ในเครื่อง): พร้อม — ${p}`))
    .catch((e) => console.warn(`[natta] ตัดฉากด้วย AI: ยังไม่พร้อม (${e instanceof Error ? e.message : e}) — จะลองใหม่เมื่อมีการใช้งาน`));
  ensureUpscaleModel()
    .then((p) => console.log(`[natta] ขยายภาพด้วย AI (Real-ESRGAN ในเครื่อง): พร้อม — ${p}`))
    .catch((e) => console.warn(`[natta] ขยายภาพด้วย AI: ยังไม่พร้อม (${e instanceof Error ? e.message : e}) — จะลองใหม่เมื่อมีการใช้งาน`));
  ensureOcrData()
    .then(() => console.log('[natta] อ่านข้อความในภาพ (Tesseract ไทย/อังกฤษ ในเครื่อง): พร้อม'))
    .catch((e) => console.warn(`[natta] อ่านข้อความในภาพ: ยังไม่พร้อม (${e instanceof Error ? e.message : e}) — จะลองใหม่เมื่อมีการใช้งาน`));

  const { app, ctx } = createApp({ cfg, db, ai: createDesignAi(cfg), images: createImageProvider(cfg) });
  // API Key ที่ผู้ดูแลตั้งในแอป (เข้ารหัสในฐานข้อมูล) มาก่อนค่าใน Environment
  await ctx.reloadAi().catch((e) => console.warn(`[natta] โหลดค่าตั้ง AI จากฐานข้อมูลไม่สำเร็จ: ${e instanceof Error ? e.message : e}`));
  console.log(`[natta] AI จัดเลย์เอาต์: ${ctx.ai ? `${ctx.ai.provider} (${ctx.ai.model})` : 'ยังไม่ตั้งค่า (ใส่ Key ในแอป: ผู้ดูแล → ตั้งค่า AI หรือ OPENAI_API_KEY/ANTHROPIC_API_KEY)'}`);
  console.log(`[natta] Image provider: ${ctx.images ? `${ctx.images.name} (${ctx.images.model})` : 'ปิดใช้งาน'}`);
  const server = app.listen(cfg.port, () => console.log(`[natta] API พร้อมใช้งานที่ http://localhost:${cfg.port}/api`));
  // ขยายภาพด้วย AI บนเซิร์ฟเวอร์ CPU น้อยอาจใช้หลายนาที
  server.requestTimeout = 30 * 60_000;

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
