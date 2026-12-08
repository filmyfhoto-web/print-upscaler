import { parseModuleList } from '@natta/shared';
/**
 * ค่าตั้งค่าจากตัวแปรสภาพแวดล้อม — API Key ทั้งหมดอยู่ฝั่ง Backend เท่านั้น
 */
function num(name: string, def: number): number {
  const v = process.env[name];
  if (v === undefined || v === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`ตัวแปร ${name} ต้องเป็นตัวเลข`);
  return n;
}

export interface Config {
  port: number;
  databaseUrl: string;
  dbSchema: string;
  dbSsl: boolean;
  jwtSecret: string;
  /** กุญแจเข้ารหัส API Key ที่ผู้ดูแลใส่ในแอป (ว่าง = ใช้ JWT_SECRET) */
  settingsSecret: string;
  jwtExpires: string;
  corsOrigins: string[];
  adminUsername: string;
  adminPassword: string;
  /** ตั้งรหัสผ่านของ ADMIN_USERNAME ใหม่จาก ADMIN_PASSWORD ตอนเริ่มเซิร์ฟเวอร์ (ใช้ชั่วคราวเมื่อลืมรหัส) */
  adminResetPassword: boolean;
  anthropicApiKey: string;
  claudeModel: string;
  /** ผู้ให้บริการ AI จัดเลย์เอาต์ */
  layoutProvider: 'claude' | 'openai' | 'none';
  openaiLayoutModel: string;
  openaiInputUsdPerMTok: number;
  openaiOutputUsdPerMTok: number;
  imageProvider: 'openai' | 'gemini' | 'none';
  openaiApiKey: string;
  openaiImageModel: string;
  geminiApiKey: string;
  geminiImageModel: string;
  /** ราคาต่อภาพที่สร้าง (USD) ใช้ประมาณการงบ */
  imageCostUsd: number;
  claudeInputUsdPerMTok: number;
  claudeOutputUsdPerMTok: number;
  aiDailyLimitUsd: number;
  aiMonthlyLimitUsd: number;
  aiPerUserDailyLimitUsd: number;
  maxUploadMb: number;
  /** Feature Flags: id โมดูลที่ปิด (DISABLED_MODULES=stamp,batch) */
  disabledModules: string[];
}

export function loadConfig(env = process.env): Config {
  const jwtSecret = env.JWT_SECRET ?? '';
  if (env.NODE_ENV === 'production' && jwtSecret.length < 32) {
    throw new Error('JWT_SECRET ต้องยาวอย่างน้อย 32 ตัวอักษรในโหมด production');
  }
  const provider = (env.IMAGE_PROVIDER ?? (env.OPENAI_API_KEY ? 'openai' : env.GEMINI_API_KEY ? 'gemini' : 'none')) as Config['imageProvider'];
  if (!['openai', 'gemini', 'none'].includes(provider)) throw new Error('IMAGE_PROVIDER ต้องเป็น openai, gemini หรือ none');
  const layoutProvider = (env.LAYOUT_PROVIDER || (env.ANTHROPIC_API_KEY ? 'claude' : env.OPENAI_API_KEY ? 'openai' : 'none')) as Config['layoutProvider'];
  if (!['claude', 'openai', 'none'].includes(layoutProvider)) throw new Error('LAYOUT_PROVIDER ต้องเป็น claude, openai หรือ none');
  return {
    port: num('PORT', 8787),
    databaseUrl: env.DATABASE_URL ?? 'postgresql://natta:natta@localhost:5432/natta',
    dbSchema: env.DB_SCHEMA ?? 'natta_studio',
    dbSsl: env.DB_SSL === 'true' || /render\.com|sslmode=require/.test(env.DATABASE_URL ?? ''),
    jwtSecret: jwtSecret || 'dev-only-secret-change-me-dev-only-secret',
    settingsSecret: env.SETTINGS_SECRET ?? '',
    jwtExpires: env.JWT_EXPIRES ?? '12h',
    corsOrigins: (env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean),
    // ตัดช่องว่าง/ขึ้นบรรทัดที่ติดมาตอนวางค่าในหน้า Environment (สาเหตุที่พบบ่อยของ "รหัสผ่านไม่ถูกต้อง")
    adminUsername: (env.ADMIN_USERNAME ?? '').trim().toLowerCase(),
    adminPassword: (env.ADMIN_PASSWORD ?? '').trim(),
    adminResetPassword: ['true', '1', 'yes'].includes((env.ADMIN_RESET_PASSWORD ?? '').trim().toLowerCase()),
    anthropicApiKey: env.ANTHROPIC_API_KEY ?? '',
    claudeModel: env.CLAUDE_MODEL ?? 'claude-opus-5-5',
    layoutProvider,
    openaiLayoutModel: env.OPENAI_LAYOUT_MODEL || 'gpt-6.2-sol',
    // ค่าเริ่มต้นตั้งไว้สูงเผื่อ เพื่อให้ระบบจำกัดงบประมาณการเกินจริงแทนที่จะต่ำกว่าจริง — ปรับตามราคาจริงของโมเดลที่ใช้
    openaiInputUsdPerMTok: num('OPENAI_INPUT_USD_PER_MTOK', 5),
    openaiOutputUsdPerMTok: num('OPENAI_OUTPUT_USD_PER_MTOK', 30),
    imageProvider: provider,
    openaiApiKey: env.OPENAI_API_KEY ?? '',
    openaiImageModel: env.OPENAI_IMAGE_MODEL ?? 'gpt-image-2',
    geminiApiKey: env.GEMINI_API_KEY ?? '',
    geminiImageModel: env.GEMINI_IMAGE_MODEL ?? 'gemini-2.5-flash-image',
    imageCostUsd: num('IMAGE_COST_USD', 0.25),
    claudeInputUsdPerMTok: num('CLAUDE_INPUT_USD_PER_MTOK', 4),
    claudeOutputUsdPerMTok: num('CLAUDE_OUTPUT_USD_PER_MTOK', 20),
    aiDailyLimitUsd: num('AI_DAILY_LIMIT_USD', 20),
    aiMonthlyLimitUsd: num('AI_MONTHLY_LIMIT_USD', 300),
    aiPerUserDailyLimitUsd: num('AI_PER_USER_DAILY_LIMIT_USD', 5),
    maxUploadMb: num('MAX_UPLOAD_MB', 60),
    disabledModules: parseModuleList(env.DISABLED_MODULES),
  };
}
