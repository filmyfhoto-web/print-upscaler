import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import { z } from 'zod';
import type { AssetInfo } from '@natta/shared';
import { detectFileType, assertSafeSvg, parseFont, weightFromSubfamily, probeImage, makeThumbnail, validateIcc } from '@natta/engine';
import type { AppContext } from '../context';
import { ah, HttpError } from '../http';
import type { AuthedRequest } from '../auth';

export const newAssetId = () => `a_${crypto.randomBytes(8).toString('hex')}`;

export function rowToAsset(r: Record<string, unknown>): AssetInfo {
  return {
    id: r.id as string,
    kind: r.kind as AssetInfo['kind'],
    name: r.name as string,
    mime: r.mime as string,
    size: r.size as number,
    width: (r.width as number | null) ?? null,
    height: (r.height as number | null) ?? null,
    createdAt: new Date(r.created_at as string).toISOString(),
    fontFamily: (r.font_family as string | null) ?? null,
  };
}

const ASSET_COLUMNS = 'id, kind, name, mime, size, width, height, font_family, created_at';

/**
 * บันทึกไฟล์ลงคลัง หลังตรวจชนิดไฟล์จากเนื้อไฟล์จริง
 * ใช้ร่วมกันทั้งการอัปโหลดและภาพที่ระบบสร้าง (AI/ประมวลผลภาพ)
 */
export async function storeAsset(
  ctx: AppContext,
  input: { data: Buffer; kind: string; name: string; ownerId: number },
): Promise<AssetInfo & { fontWarning?: string }> {
  try {
    return await storeAssetUnsafe(ctx, input);
  } catch (e) {
    // ข้อผิดพลาดจากการตรวจไฟล์ (engine) เป็นความผิดของไฟล์ ไม่ใช่ของเซิร์ฟเวอร์
    if (e instanceof HttpError || (e as { code?: string }).code) throw e;
    throw new HttpError(422, (e as Error).message || 'ไฟล์ไม่ถูกต้อง');
  }
}

async function storeAssetUnsafe(
  ctx: AppContext,
  input: { data: Buffer; kind: string; name: string; ownerId: number },
): Promise<AssetInfo & { fontWarning?: string }> {
  const { data, kind, name, ownerId } = input;
  const type = detectFileType(data);
  if (!type) throw new HttpError(415, 'ชนิดไฟล์ไม่รองรับ (รองรับ PNG, JPG, WEBP, TIFF, SVG, TTF, OTF, ICC)');
  let width: number | null = null;
  let height: number | null = null;
  let fontFamily: string | null = null;
  let fontWeight: number | null = null;
  let fontStyle: string | null = null;
  let thumbnail: Buffer | null = null;
  let fontWarning: string | undefined;

  if (kind === 'font') {
    if (type.kind !== 'font' || (type.mime !== 'font/ttf' && type.mime !== 'font/otf')) throw new HttpError(415, 'คลังฟอนต์รองรับเฉพาะไฟล์ TTF และ OTF');
    const info = parseFont(data);
    if (info.embedding === 'restricted') {
      throw new HttpError(422, `ฟอนต์ "${info.family}" ตั้งค่าลิขสิทธิ์ไว้ห้ามฝัง/ใช้งานภายนอก (Restricted License) กรุณาใช้ฟอนต์ที่ได้รับอนุญาต`);
    }
    if (!info.supportsThai) fontWarning = `ฟอนต์ "${info.family}" อาจไม่รองรับภาษาไทย`;
    fontFamily = info.family;
    fontWeight = weightFromSubfamily(info.subfamily);
    fontStyle = /italic|oblique/i.test(info.subfamily) ? 'italic' : 'normal';
  } else if (kind === 'icc') {
    if (type.kind !== 'icc') throw new HttpError(415, 'ไฟล์ไม่ใช่ ICC profile');
    validateIcc(data);
  } else {
    if (type.kind !== 'image') throw new HttpError(415, 'กรุณาอัปโหลดไฟล์รูปภาพ');
    if (type.mime === 'image/svg+xml') {
      assertSafeSvg(data);
      const m = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(data.toString('utf8'));
      width = m ? Math.round(Number(m[1])) : 1000;
      height = m ? Math.round(Number(m[2])) : 1000;
    } else {
      const p = await probeImage(data);
      if (p.width * p.height > 400_000_000) throw new HttpError(413, 'ภาพใหญ่เกิน 400 ล้านพิกเซล');
      width = p.width;
      height = p.height;
    }
    try {
      thumbnail = await makeThumbnail(data, 384);
    } catch {
      thumbnail = null;
    }
  }

  const sha = crypto.createHash('sha256').update(data).digest('hex');
  const id = newAssetId();
  const q = await ctx.db.query(
    `INSERT INTO assets (id, kind, name, mime, size, sha256, width, height, font_family, font_weight, font_style, data, thumbnail, owner_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING ${ASSET_COLUMNS}`,
    [id, kind, name.slice(0, 200), type.mime, data.length, sha, width, height, fontFamily, fontWeight, fontStyle, data, thumbnail, ownerId],
  );
  return { ...rowToAsset(q.rows[0]), fontWarning };
}

export async function loadAssetData(ctx: AppContext, id: string): Promise<{ data: Buffer; mime: string; width: number | null; height: number | null; kind: string }> {
  // ไม่กรอง deleted: ลบจากคลังแล้ว งานเก่าที่อ้างถึงยังเปิดได้
  const q = await ctx.db.query('SELECT data, mime, width, height, kind FROM assets WHERE id = $1', [id]);
  if (!q.rows[0]) throw new HttpError(404, `ไม่พบไฟล์ ${id}`);
  return q.rows[0];
}

export function assetRoutes(ctx: AppContext): Router {
  const r = Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: ctx.cfg.maxUploadMb * 1024 * 1024, files: 1 } });

  r.post(
    '/assets',
    ctx.auth,
    upload.single('file'),
    ah(async (req: AuthedRequest, res) => {
      if (!req.file) throw new HttpError(400, 'ไม่พบไฟล์');
      const body = z.object({ kind: z.enum(['logo', 'image', 'font', 'reference', 'icc', 'frame', 'background', 'outfit']), name: z.string().max(200).optional() }).parse(req.body);
      const name = body.name || Buffer.from(req.file.originalname, 'latin1').toString('utf8');
      const asset = await storeAsset(ctx, { data: req.file.buffer, kind: body.kind, name, ownerId: req.user!.id });
      res.status(201).json({ asset });
    }),
  );

  r.get(
    '/assets',
    ctx.auth,
    ah(async (req, res) => {
      const kind = typeof req.query.kind === 'string' ? req.query.kind : null;
      const q = await ctx.db.query(
        `SELECT ${ASSET_COLUMNS} FROM assets WHERE NOT deleted ${kind ? 'AND kind = $1' : "AND kind <> 'generated'"} ORDER BY created_at DESC LIMIT 500`,
        kind ? [kind] : [],
      );
      res.json({ assets: q.rows.map(rowToAsset) });
    }),
  );

  r.get(
    '/assets/:id/file',
    ctx.auth,
    ah(async (req, res) => {
      const a = await loadAssetData(ctx, String(req.params.id));
      res.setHeader('Content-Type', a.mime);
      res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (a.mime === 'image/svg+xml') res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
      res.send(a.data);
    }),
  );

  r.get(
    '/assets/:id/thumb',
    ctx.auth,
    ah(async (req, res) => {
      const q = await ctx.db.query('SELECT thumbnail FROM assets WHERE id = $1', [String(req.params.id)]);
      if (!q.rows[0]?.thumbnail) throw new HttpError(404, 'ไม่มีภาพย่อ');
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
      res.send(q.rows[0].thumbnail);
    }),
  );

  r.get(
    '/assets/:id',
    ctx.auth,
    ah(async (req, res) => {
      const q = await ctx.db.query(`SELECT ${ASSET_COLUMNS}, font_weight, font_style FROM assets WHERE id = $1 AND NOT deleted`, [String(req.params.id)]);
      if (!q.rows[0]) throw new HttpError(404, 'ไม่พบไฟล์');
      res.json({ asset: { ...rowToAsset(q.rows[0]), fontWeight: q.rows[0].font_weight, fontStyle: q.rows[0].font_style } });
    }),
  );

  r.delete(
    '/assets/:id',
    ctx.auth,
    ah(async (req: AuthedRequest, res) => {
      const q = await ctx.db.query('SELECT owner_id FROM assets WHERE id = $1 AND NOT deleted', [String(req.params.id)]);
      if (!q.rows[0]) throw new HttpError(404, 'ไม่พบไฟล์');
      if (req.user!.role !== 'admin' && q.rows[0].owner_id !== req.user!.id) throw new HttpError(403, 'ลบได้เฉพาะไฟล์ของตัวเอง');
      await ctx.db.query('UPDATE assets SET deleted = TRUE WHERE id = $1', [String(req.params.id)]);
      res.json({ ok: true });
    }),
  );

  return r;
}
