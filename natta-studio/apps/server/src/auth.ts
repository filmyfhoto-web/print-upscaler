import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import type { PublicUser, UserRole } from '@natta/shared';
import type { Db } from './db';
import type { Config } from './config';
import { HttpError } from './http';

export interface AuthedRequest extends Request {
  user?: PublicUser;
}

interface TokenPayload {
  sub: number;
  role: UserRole;
}

export async function hashPassword(pw: string): Promise<string> {
  validatePassword(pw);
  return bcrypt.hash(pw, 12);
}

export function validatePassword(pw: string): void {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร');
  if (pw.length > 128) throw new HttpError(400, 'รหัสผ่านยาวเกินไป');
}

export function verifyPassword(pw: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pw, hash);
}

export function signToken(cfg: Config, user: PublicUser): string {
  return jwt.sign({ sub: user.id, role: user.role } satisfies TokenPayload, cfg.jwtSecret, {
    expiresIn: cfg.jwtExpires as jwt.SignOptions['expiresIn'],
    issuer: 'natta-studio',
  });
}

export function rowToUser(r: { id: number; username: string; display_name: string; role: UserRole; active: boolean }): PublicUser {
  return { id: r.id, username: r.username, displayName: r.display_name, role: r.role, active: r.active };
}

/** middleware: ต้องเข้าสู่ระบบ — ตรวจ token และสถานะผู้ใช้จากฐานข้อมูลทุกครั้ง */
export function requireAuth(cfg: Config, db: Db) {
  return async (req: AuthedRequest, _res: Response, next: NextFunction) => {
    try {
      const h = req.headers.authorization ?? '';
      const m = /^Bearer (.+)$/.exec(h);
      if (!m) throw new HttpError(401, 'กรุณาเข้าสู่ระบบ');
      let payload: TokenPayload;
      try {
        payload = jwt.verify(m[1]!, cfg.jwtSecret, { issuer: 'natta-studio' }) as unknown as TokenPayload;
      } catch {
        throw new HttpError(401, 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
      }
      const r = await db.query('SELECT id, username, display_name, role, active FROM users WHERE id = $1', [payload.sub]);
      const row = r.rows[0];
      if (!row || !row.active) throw new HttpError(401, 'บัญชีนี้ถูกปิดใช้งาน');
      req.user = rowToUser(row);
      next();
    } catch (e) {
      next(e);
    }
  };
}

export function requireAdmin(req: AuthedRequest, _res: Response, next: NextFunction) {
  if (req.user?.role !== 'admin') return next(new HttpError(403, 'เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น'));
  next();
}

/** สร้างบัญชี admin คนแรกจาก ADMIN_USERNAME / ADMIN_PASSWORD ถ้ายังไม่มี admin */
export async function ensureAdmin(cfg: Config, db: Db): Promise<boolean> {
  const r = await db.query("SELECT count(*)::int AS n FROM users WHERE role = 'admin'");
  if (r.rows[0].n > 0) return false;
  if (!cfg.adminUsername || !cfg.adminPassword) {
    console.warn('[natta] ยังไม่มีผู้ดูแลระบบ: ตั้งค่า ADMIN_USERNAME และ ADMIN_PASSWORD แล้วเริ่มเซิร์ฟเวอร์ใหม่');
    return false;
  }
  await db.query('INSERT INTO users (username, display_name, password_hash, role) VALUES ($1, $2, $3, $4)', [
    cfg.adminUsername.toLowerCase(),
    'ผู้ดูแลระบบ',
    await hashPassword(cfg.adminPassword),
    'admin',
  ]);
  return true;
}

/**
 * ADMIN_RESET_PASSWORD=true: ตั้งรหัสผ่านของบัญชี ADMIN_USERNAME เป็น ADMIN_PASSWORD
 * (เปิดใช้งานบัญชีและให้สิทธิ์ admin ถ้ายังไม่มีบัญชีนี้จะสร้างให้) — ใช้ชั่วคราวเมื่อลืมรหัส แล้วลบค่านี้ออก
 */
export async function resetAdminPassword(cfg: Config, db: Db): Promise<boolean> {
  if (!cfg.adminResetPassword) return false;
  if (!cfg.adminUsername || !cfg.adminPassword) {
    console.warn('[natta] ADMIN_RESET_PASSWORD เปิดอยู่ แต่ยังไม่ได้ตั้ง ADMIN_USERNAME / ADMIN_PASSWORD');
    return false;
  }
  const username = cfg.adminUsername.toLowerCase();
  const hash = await hashPassword(cfg.adminPassword);
  const r = await db.query("UPDATE users SET password_hash = $2, role = 'admin', active = TRUE WHERE username = $1", [username, hash]);
  if (!r.rowCount) {
    await db.query('INSERT INTO users (username, display_name, password_hash, role) VALUES ($1, $2, $3, $4)', [username, 'ผู้ดูแลระบบ', hash, 'admin']);
  }
  return true;
}
