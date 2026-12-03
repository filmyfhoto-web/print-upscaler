import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { DesignDocumentSchema, BUILTIN_TEMPLATES, TEMPLATE_CATEGORIES, type ProjectSummary } from '@natta/shared';
import type { AppContext } from '../context';
import { ah, HttpError } from '../http';
import type { AuthedRequest } from '../auth';

const STATUS = z.enum(['design', 'review', 'approved', 'waiting_production', 'producing', 'done']);
/** ภาพย่อส่งมาเป็น data URL PNG/JPEG ขนาดไม่เกิน ~1.5MB */
const Thumb = z
  .string()
  .regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/)
  .max(2_000_000)
  .nullable()
  .optional();

const thumbToBuffer = (t: string | null | undefined) => (t ? Buffer.from(t.split(',')[1]!, 'base64') : null);

/** บันทึก revision อัตโนมัติไม่บ่อยกว่าทุก 10 นาที (บันทึกด้วยมือจะสร้าง revision ทุกครั้ง) */
const AUTOSAVE_REVISION_MINUTES = 10;

function rowToSummary(r: Record<string, unknown>): ProjectSummary {
  return {
    id: r.id as string,
    jobNo: r.job_no as string,
    name: r.name as string,
    customerName: r.customer_name as string,
    status: r.status as string,
    updatedAt: new Date(r.updated_at as string).toISOString(),
    createdBy: (r.created_by_name as string) ?? '',
    hasThumbnail: !!r.has_thumb,
  };
}

/** เลขที่งานอัตโนมัติ: NT-ปีเดือน(พ.ศ.)-ลำดับ เช่น NT-6912-0001 */
async function nextJobNo(ctx: AppContext): Promise<string> {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Bangkok' }));
  const prefix = `NT-${String((now.getFullYear() + 543) % 100).padStart(2, '0')}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const q = await ctx.db.query(
    `INSERT INTO job_counters (prefix, value) VALUES ($1, 1)
     ON CONFLICT (prefix) DO UPDATE SET value = job_counters.value + 1 RETURNING value`,
    [prefix],
  );
  return `${prefix}-${String(q.rows[0].value).padStart(4, '0')}`;
}

export function projectRoutes(ctx: AppContext): Router {
  const r = Router();
  const SUMMARY_SQL = `SELECT p.id, p.job_no, p.name, p.customer_name, p.status, p.updated_at, (p.thumbnail IS NOT NULL) AS has_thumb,
     COALESCE(NULLIF(u.display_name, ''), u.username) AS created_by_name
     FROM projects p LEFT JOIN users u ON u.id = p.created_by`;

  r.get(
    '/projects',
    ctx.auth,
    ah(async (req, res) => {
      const qs = z.object({ q: z.string().max(100).optional(), status: STATUS.optional() }).parse(req.query);
      const where = ['NOT p.deleted'];
      const vals: unknown[] = [];
      if (qs.q) {
        vals.push(`%${qs.q}%`);
        where.push(`(p.name ILIKE $${vals.length} OR p.customer_name ILIKE $${vals.length} OR p.job_no ILIKE $${vals.length})`);
      }
      if (qs.status) {
        vals.push(qs.status);
        where.push(`p.status = $${vals.length}`);
      }
      const q = await ctx.db.query(`${SUMMARY_SQL} WHERE ${where.join(' AND ')} ORDER BY p.updated_at DESC LIMIT 300`, vals);
      res.json({ projects: q.rows.map(rowToSummary) });
    }),
  );

  r.post(
    '/projects',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const body = z
        .object({
          name: z.string().min(1).max(200),
          customerName: z.string().max(200).default(''),
          status: STATUS.default('design'),
          note: z.string().max(5000).default(''),
          document: DesignDocumentSchema,
          thumbnail: Thumb,
        })
        .parse(req.body);
      const id = `p_${crypto.randomBytes(8).toString('hex')}`;
      const jobNo = await nextJobNo(ctx);
      const client = await ctx.db.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO projects (id, job_no, name, customer_name, status, note, document, thumbnail, created_by, updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)`,
          [id, jobNo, body.name, body.customerName, body.status, body.note, body.document, thumbToBuffer(body.thumbnail), req.user!.id],
        );
        await client.query('INSERT INTO project_revisions (project_id, document, note, created_by) VALUES ($1,$2,$3,$4)', [id, body.document, 'สร้างงาน', req.user!.id]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
      await ctx.audit(req.user!.id, 'project.create', id);
      res.status(201).json({ id, jobNo });
    }),
  );

  r.get(
    '/projects/:id',
    ctx.auth,
    ah(async (req, res) => {
      const q = await ctx.db.query('SELECT id, job_no, name, customer_name, status, note, document, updated_at FROM projects WHERE id = $1 AND NOT deleted', [String(req.params.id)]);
      const p = q.rows[0];
      if (!p) throw new HttpError(404, 'ไม่พบงาน');
      res.json({ project: { id: p.id, jobNo: p.job_no, name: p.name, customerName: p.customer_name, status: p.status, note: p.note, document: p.document, updatedAt: new Date(p.updated_at).toISOString() } });
    }),
  );

  r.put(
    '/projects/:id',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const id = String(req.params.id);
      const body = z
        .object({
          name: z.string().min(1).max(200).optional(),
          customerName: z.string().max(200).optional(),
          status: STATUS.optional(),
          note: z.string().max(5000).optional(),
          document: DesignDocumentSchema.optional(),
          thumbnail: Thumb,
          autosave: z.boolean().default(false),
          revisionNote: z.string().max(200).default(''),
          /** ป้องกันการบันทึกทับงานที่คนอื่นแก้ไปแล้ว */
          baseUpdatedAt: z.string().optional(),
        })
        .parse(req.body);
      const client = await ctx.db.connect();
      try {
        await client.query('BEGIN');
        const cur = await client.query('SELECT updated_at FROM projects WHERE id = $1 AND NOT deleted FOR UPDATE', [id]);
        if (!cur.rows[0]) throw new HttpError(404, 'ไม่พบงาน');
        if (body.baseUpdatedAt && new Date(cur.rows[0].updated_at).getTime() > new Date(body.baseUpdatedAt).getTime() + 1) {
          throw new HttpError(409, 'งานนี้ถูกแก้ไขโดยผู้อื่นหลังจากที่คุณเปิด กรุณาเปิดงานใหม่หรือบันทึกเป็นสำเนา', 'conflict');
        }
        const sets: string[] = ['updated_at = now()', 'updated_by = $1'];
        const vals: unknown[] = [req.user!.id];
        const add = (col: string, v: unknown) => {
          vals.push(v);
          sets.push(`${col} = $${vals.length}`);
        };
        if (body.name !== undefined) add('name', body.name);
        if (body.customerName !== undefined) add('customer_name', body.customerName);
        if (body.status !== undefined) add('status', body.status);
        if (body.note !== undefined) add('note', body.note);
        if (body.document !== undefined) add('document', body.document);
        if (body.thumbnail !== undefined) add('thumbnail', thumbToBuffer(body.thumbnail));
        vals.push(id);
        const upd = await client.query(`UPDATE projects SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING updated_at`, vals);
        let revision = false;
        if (body.document) {
          let make = !body.autosave;
          if (body.autosave) {
            const last = await client.query('SELECT created_at FROM project_revisions WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1', [id]);
            make = !last.rows[0] || Date.now() - new Date(last.rows[0].created_at).getTime() > AUTOSAVE_REVISION_MINUTES * 60_000;
          }
          if (make) {
            await client.query('INSERT INTO project_revisions (project_id, document, note, created_by) VALUES ($1,$2,$3,$4)', [
              id,
              body.document,
              body.revisionNote || (body.autosave ? 'บันทึกอัตโนมัติ' : 'บันทึก'),
              req.user!.id,
            ]);
            revision = true;
          }
        }
        await client.query('COMMIT');
        res.json({ ok: true, revision, updatedAt: new Date(upd.rows[0].updated_at).toISOString() });
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    }),
  );

  r.post(
    '/projects/:id/duplicate',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const src = await ctx.db.query('SELECT * FROM projects WHERE id = $1 AND NOT deleted', [String(req.params.id)]);
      const p = src.rows[0];
      if (!p) throw new HttpError(404, 'ไม่พบงาน');
      const id = `p_${crypto.randomBytes(8).toString('hex')}`;
      const jobNo = await nextJobNo(ctx);
      await ctx.db.query(
        `INSERT INTO projects (id, job_no, name, customer_name, status, note, document, thumbnail, created_by, updated_by)
         VALUES ($1,$2,$3,$4,'design',$5,$6,$7,$8,$8)`,
        [id, jobNo, `${p.name} (สำเนา)`, p.customer_name, p.note, p.document, p.thumbnail, req.user!.id],
      );
      await ctx.db.query('INSERT INTO project_revisions (project_id, document, note, created_by) VALUES ($1,$2,$3,$4)', [id, p.document, `คัดลอกจาก ${p.job_no}`, req.user!.id]);
      res.status(201).json({ id, jobNo });
    }),
  );

  r.get(
    '/projects/:id/thumbnail',
    ctx.auth,
    ah(async (req, res) => {
      const q = await ctx.db.query('SELECT thumbnail FROM projects WHERE id = $1', [String(req.params.id)]);
      if (!q.rows[0]?.thumbnail) throw new HttpError(404, 'ไม่มีภาพย่อ');
      res.setHeader('Content-Type', 'image/jpeg');
      res.send(q.rows[0].thumbnail);
    }),
  );

  r.get(
    '/projects/:id/revisions',
    ctx.auth,
    ah(async (req, res) => {
      const q = await ctx.db.query(
        `SELECT r.id, r.created_at, r.note, COALESCE(NULLIF(u.display_name,''), u.username) AS by
         FROM project_revisions r LEFT JOIN users u ON u.id = r.created_by WHERE r.project_id = $1 ORDER BY r.created_at DESC LIMIT 200`,
        [String(req.params.id)],
      );
      res.json({ revisions: q.rows.map((x) => ({ id: x.id, createdAt: new Date(x.created_at).toISOString(), createdBy: x.by ?? '', note: x.note })) });
    }),
  );

  r.get(
    '/projects/:id/revisions/:rev',
    ctx.auth,
    ah(async (req, res) => {
      const q = await ctx.db.query('SELECT document FROM project_revisions WHERE project_id = $1 AND id = $2', [String(req.params.id), Number(req.params.rev)]);
      if (!q.rows[0]) throw new HttpError(404, 'ไม่พบประวัติ');
      res.json({ document: q.rows[0].document });
    }),
  );

  r.delete(
    '/projects/:id',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const q = await ctx.db.query('SELECT created_by FROM projects WHERE id = $1 AND NOT deleted', [String(req.params.id)]);
      if (!q.rows[0]) throw new HttpError(404, 'ไม่พบงาน');
      if (req.user!.role !== 'admin' && q.rows[0].created_by !== req.user!.id) throw new HttpError(403, 'ลบได้เฉพาะงานของตัวเอง (หรือ Admin)');
      await ctx.db.query('UPDATE projects SET deleted = TRUE WHERE id = $1', [String(req.params.id)]);
      await ctx.audit(req.user!.id, 'project.delete', String(req.params.id));
      res.json({ ok: true });
    }),
  );

  // ----- แม่แบบ -----
  r.get(
    '/templates',
    ctx.auth,
    ah(async (_req, res) => {
      const q = await ctx.db.query(
        `SELECT t.id, t.name, t.category, t.description, (t.thumbnail IS NOT NULL) AS has_thumb, t.created_by, COALESCE(NULLIF(u.display_name,''), u.username) AS by
         FROM templates t LEFT JOIN users u ON u.id = t.created_by WHERE NOT t.deleted ORDER BY t.updated_at DESC`,
      );
      res.json({
        categories: TEMPLATE_CATEGORIES,
        builtin: BUILTIN_TEMPLATES.map((t) => ({ id: t.id, name: t.name, category: t.category, description: t.description })),
        custom: q.rows.map((t) => ({ id: t.id, name: t.name, category: t.category, description: t.description, hasThumbnail: t.has_thumb, createdBy: t.by ?? '', createdById: t.created_by })),
      });
    }),
  );

  r.get(
    '/templates/:id',
    ctx.auth,
    ah(async (req, res) => {
      const id = String(req.params.id);
      const builtin = BUILTIN_TEMPLATES.find((t) => t.id === id);
      if (builtin) {
        res.json({ template: { id, name: builtin.name, category: builtin.category, document: builtin.build(), builtin: true } });
        return;
      }
      const q = await ctx.db.query('SELECT id, name, category, description, document FROM templates WHERE id = $1 AND NOT deleted', [id]);
      if (!q.rows[0]) throw new HttpError(404, 'ไม่พบแม่แบบ');
      res.json({ template: { ...q.rows[0], builtin: false } });
    }),
  );

  r.get(
    '/templates/:id/thumbnail',
    ctx.auth,
    ah(async (req, res) => {
      const q = await ctx.db.query('SELECT thumbnail FROM templates WHERE id = $1', [String(req.params.id)]);
      if (!q.rows[0]?.thumbnail) throw new HttpError(404, 'ไม่มีภาพย่อ');
      res.setHeader('Content-Type', 'image/jpeg');
      res.send(q.rows[0].thumbnail);
    }),
  );

  const TemplateBody = z.object({
    name: z.string().min(1).max(200),
    category: z.enum(TEMPLATE_CATEGORIES.map((c) => c.id) as [string, ...string[]]),
    description: z.string().max(1000).default(''),
    document: DesignDocumentSchema,
    thumbnail: Thumb,
  });

  r.post(
    '/templates',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const body = TemplateBody.parse(req.body);
      const id = `t_${crypto.randomBytes(8).toString('hex')}`;
      await ctx.db.query('INSERT INTO templates (id, name, category, description, document, thumbnail, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)', [
        id, body.name, body.category, body.description, body.document, thumbToBuffer(body.thumbnail), req.user!.id,
      ]);
      res.status(201).json({ id });
    }),
  );

  r.put(
    '/templates/:id',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const body = TemplateBody.parse(req.body);
      const q = await ctx.db.query('SELECT created_by FROM templates WHERE id = $1 AND NOT deleted', [String(req.params.id)]);
      if (!q.rows[0]) throw new HttpError(404, 'ไม่พบแม่แบบ (แม่แบบมาตรฐานแก้ไม่ได้ ให้บันทึกเป็นแม่แบบใหม่)');
      if (req.user!.role !== 'admin' && q.rows[0].created_by !== req.user!.id) throw new HttpError(403, 'แก้ไขได้เฉพาะแม่แบบของตัวเอง');
      await ctx.db.query('UPDATE templates SET name=$1, category=$2, description=$3, document=$4, thumbnail=COALESCE($5, thumbnail), updated_at=now() WHERE id=$6', [
        body.name, body.category, body.description, body.document, thumbToBuffer(body.thumbnail), String(req.params.id),
      ]);
      res.json({ ok: true });
    }),
  );

  r.delete(
    '/templates/:id',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const q = await ctx.db.query('SELECT created_by FROM templates WHERE id = $1 AND NOT deleted', [String(req.params.id)]);
      if (!q.rows[0]) throw new HttpError(404, 'ไม่พบแม่แบบ');
      if (req.user!.role !== 'admin' && q.rows[0].created_by !== req.user!.id) throw new HttpError(403, 'ลบได้เฉพาะแม่แบบของตัวเอง');
      await ctx.db.query('UPDATE templates SET deleted = TRUE WHERE id = $1', [String(req.params.id)]);
      res.json({ ok: true });
    }),
  );

  return r;
}
