import crypto from 'node:crypto';
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import type { Config } from '../config';
import type { Db } from '../db';
import { HttpError } from '../http';

/**
 * API Key ของ AI ที่ผู้ดูแลใส่ในแอป
 * - เก็บในฐานข้อมูลแบบเข้ารหัส (AES-256-GCM) ที่ Backend เท่านั้น — หน้าจอเห็นแค่ 4 ตัวท้าย
 * - ค่าที่ใส่ในแอปมาก่อนตัวแปรสภาพแวดล้อม (Render Environment) ถ้าลบในแอป จะกลับไปใช้ค่าใน Environment
 */
export type KeyName = 'openai' | 'gemini' | 'anthropic';
export const KEY_NAMES: KeyName[] = ['openai', 'gemini', 'anthropic'];
const SECRET_ROW: Record<KeyName, string> = { openai: 'openai_api_key', gemini: 'gemini_api_key', anthropic: 'anthropic_api_key' };
const ENV_NAME: Record<KeyName, string> = { openai: 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY', anthropic: 'ANTHROPIC_API_KEY' };

export interface AiOverrides {
  keys: Partial<Record<KeyName, { key: string; hint: string; updatedAt: string }>>;
  /** Key ที่ถอดรหัสไม่ได้ (เปลี่ยน JWT_SECRET/SETTINGS_SECRET) — ต้องใส่ใหม่ */
  unreadable: KeyName[];
  imageProvider?: Config['imageProvider'];
  layoutProvider?: Config['layoutProvider'];
}

function cipherKey(cfg: Config): Buffer {
  return crypto.createHash('sha256').update(`natta-settings:${cfg.settingsSecret || cfg.jwtSecret}`).digest();
}

export function encryptSecret(cfg: Config, plain: string): Buffer {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', cipherKey(cfg), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}

export function decryptSecret(cfg: Config, blob: Buffer): string {
  const d = crypto.createDecipheriv('aes-256-gcm', cipherKey(cfg), blob.subarray(0, 12));
  d.setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([d.update(blob.subarray(28)), d.final()]).toString('utf8');
}

export const keyHint = (k: string) => (k.length > 8 ? `…${k.slice(-4)}` : '…');

/** ตรวจรูปแบบ Key คร่าว ๆ (กันวางรหัสผ่าน ChatGPT หรือ Key ผิดเจ้า) */
export function validateKey(name: KeyName, key: string): string {
  const k = key.trim();
  if (/\s/.test(k) || k.length < 20 || k.length > 400) throw new HttpError(400, 'รูปแบบ API Key ไม่ถูกต้อง — คัดลอกมาทั้งชุดโดยไม่มีช่องว่าง');
  if (name === 'openai' && !k.startsWith('sk-')) throw new HttpError(400, 'OpenAI API Key ต้องขึ้นต้นด้วย sk- (สร้างที่ platform.openai.com → API keys — รหัสผ่าน ChatGPT ใช้แทนไม่ได้)');
  if (name === 'openai' && k.startsWith('sk-ant-')) throw new HttpError(400, 'นี่เป็น Key ของ Anthropic (Claude) — ใส่ในช่อง Claude แทน');
  if (name === 'anthropic' && !k.startsWith('sk-ant-')) throw new HttpError(400, 'Anthropic API Key ต้องขึ้นต้นด้วย sk-ant- (สร้างที่ platform.claude.com)');
  if (name === 'gemini' && !k.startsWith('AIza')) throw new HttpError(400, 'Gemini API Key ต้องขึ้นต้นด้วย AIza (สร้างที่ aistudio.google.com)');
  return k;
}

export async function loadAiOverrides(db: Db, cfg: Config): Promise<AiOverrides> {
  const q = await db.query<{ name: string; value: string; secret: Buffer | null; hint: string; updated_at: Date }>('SELECT name, value, secret, hint, updated_at FROM app_settings');
  const out: AiOverrides = { keys: {}, unreadable: [] };
  for (const row of q.rows) {
    const kn = KEY_NAMES.find((n) => SECRET_ROW[n] === row.name);
    if (kn && row.secret) {
      try {
        out.keys[kn] = { key: decryptSecret(cfg, row.secret), hint: row.hint, updatedAt: row.updated_at.toISOString() };
      } catch {
        out.unreadable.push(kn);
      }
    }
    if (row.name === 'image_provider' && ['openai', 'gemini', 'none'].includes(row.value)) out.imageProvider = row.value as Config['imageProvider'];
    if (row.name === 'layout_provider' && ['openai', 'claude', 'none'].includes(row.value)) out.layoutProvider = row.value as Config['layoutProvider'];
  }
  return out;
}

/** ค่าตั้งที่ใช้จริง = ค่าในแอป (ถ้ามี) ทับค่าใน Environment */
export function effectiveConfig(cfg: Config, ov: AiOverrides): Config {
  const openaiApiKey = ov.keys.openai?.key ?? cfg.openaiApiKey;
  const geminiApiKey = ov.keys.gemini?.key ?? cfg.geminiApiKey;
  const anthropicApiKey = ov.keys.anthropic?.key ?? cfg.anthropicApiKey;
  const imageProvider = ov.imageProvider ?? (cfg.imageProvider !== 'none' ? cfg.imageProvider : openaiApiKey ? 'openai' : geminiApiKey ? 'gemini' : 'none');
  const layoutProvider = ov.layoutProvider ?? (cfg.layoutProvider !== 'none' ? cfg.layoutProvider : anthropicApiKey ? 'claude' : openaiApiKey ? 'openai' : 'none');
  return { ...cfg, openaiApiKey, geminiApiKey, anthropicApiKey, imageProvider, layoutProvider };
}

export function keySources(cfg: Config, ov: AiOverrides) {
  const envKey: Record<KeyName, string> = { openai: cfg.openaiApiKey, gemini: cfg.geminiApiKey, anthropic: cfg.anthropicApiKey };
  return Object.fromEntries(
    KEY_NAMES.map((n) => {
      const app = ov.keys[n];
      if (app) return [n, { source: 'app' as const, hint: app.hint, updatedAt: app.updatedAt, envAlsoSet: !!envKey[n], unreadable: false }];
      if (envKey[n]) return [n, { source: 'env' as const, hint: keyHint(envKey[n]), envName: ENV_NAME[n], unreadable: ov.unreadable.includes(n) }];
      return [n, { source: 'none' as const, unreadable: ov.unreadable.includes(n) }];
    }),
  ) as Record<KeyName, { source: 'app' | 'env' | 'none'; hint?: string; updatedAt?: string; envAlsoSet?: boolean; envName?: string; unreadable: boolean }>;
}

export async function saveKey(db: Db, cfg: Config, name: KeyName, key: string, userId: number): Promise<void> {
  await db.query(
    `INSERT INTO app_settings (name, secret, hint, updated_by, updated_at) VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (name) DO UPDATE SET secret = EXCLUDED.secret, hint = EXCLUDED.hint, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [SECRET_ROW[name], encryptSecret(cfg, key), keyHint(key), userId],
  );
}

export async function deleteKey(db: Db, name: KeyName): Promise<void> {
  await db.query('DELETE FROM app_settings WHERE name = $1', [SECRET_ROW[name]]);
}

export async function saveValue(db: Db, name: 'image_provider' | 'layout_provider', value: string | null, userId: number): Promise<void> {
  if (value === null) {
    await db.query('DELETE FROM app_settings WHERE name = $1', [name]);
    return;
  }
  await db.query(
    `INSERT INTO app_settings (name, value, updated_by, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [name, value, userId],
  );
}

/**
 * ทดสอบ Key กับผู้ให้บริการจริงด้วยคำขอที่ไม่เสียค่าใช้จ่าย (อ่านรายชื่อ/ข้อมูลโมเดล ไม่สร้างภาพหรือข้อความ)
 */
export async function testKey(name: KeyName, key: string, cfg: Config): Promise<{ ok: boolean; message: string }> {
  const why = (e: unknown) => {
    const st = (e as { status?: number }).status;
    if (st === 401) return 'Key ไม่ถูกต้องหรือถูกยกเลิกแล้ว (401)';
    if (st === 403) return 'Key นี้ไม่มีสิทธิ์ใช้งาน (403) — ตรวจสิทธิ์/การยืนยันองค์กรในบัญชีผู้ให้บริการ';
    if (st === 429) return 'ถูกจำกัดการใช้งานหรือเครดิตหมด (429) — ตรวจยอดเครดิตในบัญชีผู้ให้บริการ';
    const msg = e instanceof Error ? e.message : String(e);
    if (!st && /connection|fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|timed? ?out|abort/i.test(msg)) {
      return 'เซิร์ฟเวอร์ติดต่อผู้ให้บริการ AI ไม่ได้ (อินเทอร์เน็ตของเซิร์ฟเวอร์ถูกบล็อกหรือหมดเวลา) — Key ยังไม่ได้ถูกตรวจ ลองใหม่อีกครั้ง';
    }
    return msg.slice(0, 300);
  };
  try {
    if (name === 'openai') {
      const client = new OpenAI({ apiKey: key, maxRetries: 0, timeout: 20_000 });
      try {
        await client.models.retrieve(cfg.openaiImageModel);
      } catch (e) {
        if ((e as { status?: number }).status === 404) {
          await client.models.list();
          return { ok: true, message: `Key ใช้ได้ แต่บัญชีนี้ยังไม่เห็นโมเดลสร้างภาพ ${cfg.openaiImageModel} — อาจต้องยืนยันองค์กร (Verify organization) ใน platform.openai.com ก่อน` };
        }
        throw e;
      }
      return { ok: true, message: `เชื่อมต่อ OpenAI สำเร็จ · ใช้โมเดลสร้างภาพ ${cfg.openaiImageModel} ได้` };
    }
    if (name === 'gemini') {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${cfg.geminiImageModel}`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(20_000) });
      if (r.ok) return { ok: true, message: `เชื่อมต่อ Gemini สำเร็จ · ใช้โมเดล ${cfg.geminiImageModel} ได้` };
      const body = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
      return { ok: false, message: r.status === 400 || r.status === 403 ? `Key ไม่ถูกต้องหรือไม่มีสิทธิ์ (${r.status})` : `Gemini: ${body.error?.message ?? r.status}` };
    }
    const client = new Anthropic({ apiKey: key, maxRetries: 0, timeout: 20_000 });
    await client.models.list({ limit: 1 });
    return { ok: true, message: 'เชื่อมต่อ Claude (Anthropic) สำเร็จ' };
  } catch (e) {
    return { ok: false, message: why(e) };
  }
}
