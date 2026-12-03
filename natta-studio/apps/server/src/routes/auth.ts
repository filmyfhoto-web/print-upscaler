import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import type { AppContext } from '../context';
import { ah, HttpError } from '../http';
import { hashPassword, requireAdmin, rowToUser, signToken, verifyPassword, type AuthedRequest } from '../auth';

export function authRoutes(ctx: AppContext): Router {
  const r = Router();
  const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'พยายามเข้าสู่ระบบหลายครั้งเกินไป กรุณารอ 15 นาที' } });

  r.post(
    '/auth/login',
    loginLimiter,
    ah(async (req, res) => {
      const body = z.object({ username: z.string().min(1).max(64), password: z.string().min(1).max(128) }).parse(req.body);
      const q = await ctx.db.query('SELECT * FROM users WHERE username = $1', [body.username.toLowerCase().trim()]);
      const row = q.rows[0];
      const ok = row ? await verifyPassword(body.password, row.password_hash) : false;
      if (!row || !ok) throw new HttpError(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
      if (!row.active) throw new HttpError(403, 'บัญชีนี้ถูกปิดใช้งาน');
      const user = rowToUser(row);
      await ctx.audit(user.id, 'login');
      res.json({ token: signToken(ctx.cfg, user), user });
    }),
  );

  r.get('/auth/me', ctx.auth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  r.post(
    '/auth/change-password',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const body = z.object({ currentPassword: z.string(), newPassword: z.string() }).parse(req.body);
      const q = await ctx.db.query('SELECT password_hash FROM users WHERE id = $1', [req.user!.id]);
      if (!(await verifyPassword(body.currentPassword, q.rows[0].password_hash))) throw new HttpError(400, 'รหัสผ่านเดิมไม่ถูกต้อง');
      await ctx.db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(body.newPassword), req.user!.id]);
      res.json({ ok: true });
    }),
  );

  // ----- จัดการผู้ใช้ (Admin) -----
  r.get(
    '/users',
    ctx.auth,
    requireAdmin,
    ah(async (_req, res) => {
      const q = await ctx.db.query('SELECT id, username, display_name, role, active FROM users ORDER BY id');
      res.json({ users: q.rows.map(rowToUser) });
    }),
  );

  r.post(
    '/users',
    ctx.auth,
    requireAdmin,
    ah(async (req: AuthedRequest, res) => {
      const body = z
        .object({
          username: z.string().regex(/^[a-z0-9._-]{3,32}$/i, 'ชื่อผู้ใช้ใช้ได้เฉพาะ a-z 0-9 . _ - (3-32 ตัว)'),
          displayName: z.string().max(100).default(''),
          password: z.string(),
          role: z.enum(['admin', 'employee']),
        })
        .parse(req.body);
      const q = await ctx.db.query(
        'INSERT INTO users (username, display_name, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id, username, display_name, role, active',
        [body.username.toLowerCase(), body.displayName, await hashPassword(body.password), body.role],
      );
      await ctx.audit(req.user!.id, 'user.create', body.username);
      res.status(201).json({ user: rowToUser(q.rows[0]) });
    }),
  );

  r.patch(
    '/users/:id',
    ctx.auth,
    requireAdmin,
    ah(async (req: AuthedRequest, res) => {
      const id = Number(req.params.id);
      const body = z
        .object({
          displayName: z.string().max(100).optional(),
          role: z.enum(['admin', 'employee']).optional(),
          active: z.boolean().optional(),
          password: z.string().optional(),
        })
        .parse(req.body);
      if (id === req.user!.id && (body.active === false || body.role === 'employee')) {
        throw new HttpError(400, 'ไม่สามารถลดสิทธิ์หรือปิดบัญชีของตัวเองได้');
      }
      const sets: string[] = [];
      const vals: unknown[] = [];
      if (body.displayName !== undefined) { vals.push(body.displayName); sets.push(`display_name = $${vals.length}`); }
      if (body.role !== undefined) { vals.push(body.role); sets.push(`role = $${vals.length}`); }
      if (body.active !== undefined) { vals.push(body.active); sets.push(`active = $${vals.length}`); }
      if (body.password) { vals.push(await hashPassword(body.password)); sets.push(`password_hash = $${vals.length}`); }
      if (!sets.length) throw new HttpError(400, 'ไม่มีข้อมูลที่ต้องแก้ไข');
      vals.push(id);
      const q = await ctx.db.query(`UPDATE users SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING id, username, display_name, role, active`, vals);
      if (!q.rows[0]) throw new HttpError(404, 'ไม่พบผู้ใช้');
      await ctx.audit(req.user!.id, 'user.update', String(id));
      res.json({ user: rowToUser(q.rows[0]) });
    }),
  );

  return r;
}
