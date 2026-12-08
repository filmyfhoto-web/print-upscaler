import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { PDFDocument } from 'pdf-lib';
import { API_LEVEL, createEmptyDocument, type AiLayoutResponse, type AiEditResponse } from '@natta/shared';
import { loadConfig } from '../src/config';
import { createPool, migrate, type Db } from '../src/db';
import { createApp } from '../src/app';
import { ensureAdmin, resetAdminPassword } from '../src/auth';
import { mattingModelPath, setModelDir } from '@natta/engine';
import type { DesignAi, LayoutRequest } from '../src/ai/claude';
import type { ImageProvider } from '../src/ai/image-provider';
import { decryptSecret, loadAiOverrides } from '../src/ai/settings';
import { keepMaskFromMatte } from '../src/ai/portrait';

/**
 * Integration tests: ใช้ PostgreSQL จริง (TEST_DATABASE_URL)
 * AI ภายนอก (Claude / Image Provider) ถูกแทนด้วย test double เฉพาะในชุดทดสอบนี้เท่านั้น
 */
const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://natta:natta@localhost:5432/natta_test';
const SCHEMA = 'natta_studio_test';
const FONT = path.resolve(__dirname, '../../desktop/public/fonts/Prompt-Regular.ttf');

class TestDesignAi implements DesignAi {
  readonly provider = 'anthropic' as const;
  readonly model = 'test-double';
  lastRequest: LayoutRequest | null = null;
  async generateLayouts(req: LayoutRequest) {
    this.lastRequest = req;
    const photo = req.assets.find((a) => a.kind === 'photo');
    const data: AiLayoutResponse = {
      variants: [
        {
          title: 'แบบทดสอบ',
          concept: 'ทดสอบ',
          background: { kind: 'generated', colors: ['#102A43', '#3F82C4'], angle: 90, imagePrompt: 'blue abstract waves' },
          elements: [
            // ตั้งใจพิมพ์วรรณยุกต์ผิดลำดับ → ระบบต้องคืนข้อความลูกค้า
            { kind: 'text', name: 'หัวเรื่อง', xPct: 5, yPct: 5, wPct: 90, hPct: 20, rotation: 0, text: req.requiredTexts[0]!.replace('ี่', '่ี'), fontFamily: 'Kanit', fontWeight: 700, fontSizePctOfHeight: 12, textAlign: 'center', color: '#FFFFFF', gradientColors: null, strokes: [{ color: '#000000', widthPctOfFont: 8 }], shadow: true, curve: 0, assetId: null, mask: null, shape: null, strokeColor: null, strokeWidthPct: null, cornerRadiusPct: null },
            ...(photo ? [{ kind: 'photo' as const, name: 'รูป', xPct: 60, yPct: 40, wPct: 35, hPct: 50, rotation: 0, text: null, fontFamily: null, fontWeight: null, fontSizePctOfHeight: null, textAlign: null, color: null, gradientColors: null, strokes: null, shadow: null, curve: null, assetId: photo.id, mask: 'none' as const, shape: null, strokeColor: null, strokeWidthPct: null, cornerRadiusPct: null }] : []),
          ],
        },
      ],
    };
    return { data, model: this.model, inputTokens: 5000, outputTokens: 3000 };
  }
  async editLayers(req: { selectedIds: string[] }) {
    const data: AiEditResponse = {
      summary: 'เปลี่ยนสีเป็นแดง',
      edits: [
        { id: req.selectedIds[0]!, xPct: null, yPct: null, wPct: null, hPct: null, rotation: null, opacity: null, text: 'แก้ข้อความลูกค้า', fontFamily: null, fontWeight: null, fontSizePctOfHeight: null, textAlign: null, color: '#FF0000', gradientColors: null, strokes: null, shadow: null, curve: null },
        { id: 'not-selected', xPct: 0, yPct: 0, wPct: null, hPct: null, rotation: null, opacity: null, text: null, fontFamily: null, fontWeight: null, fontSizePctOfHeight: null, textAlign: null, color: '#00FF00', gradientColors: null, strokes: null, shadow: null, curve: null },
      ],
      removeIds: [],
      additions: [],
    };
    return { data, model: this.model, inputTokens: 2000, outputTokens: 500 };
  }
}

class TestImageProvider implements ImageProvider {
  readonly name = 'test-images';
  readonly model = 'test-double';
  prompts: string[] = [];
  async generate({ prompt }: { prompt: string }) {
    this.prompts.push(prompt);
    return sharp({ create: { width: 1536, height: 1024, channels: 3, background: '#224488' } }).png().toBuffer();
  }
  editPrompts: string[] = [];
  editSizes: Array<[number, number]> = [];
  composed: Array<{ prompt: string; images: number }> = [];
  canvasAspect() {
    return 1.5;
  }
  async edit({ image, prompt }: { image: Buffer; prompt: string }) {
    this.editPrompts.push(prompt);
    const m = await sharp(image).metadata();
    this.editSizes.push([m.width!, m.height!]);
    if (prompt.includes('pure green')) {
      // ตัดสิ่งของ: ฉากเป็นเขียวล้วน มีวัตถุสีแดงตรงกลาง
      const obj = await sharp({ create: { width: 512, height: 384, channels: 3, background: '#cc2222' } }).png().toBuffer();
      return sharp({ create: { width: 1536, height: 1024, channels: 3, background: '#00ff00' } }).composite([{ input: obj, left: 512, top: 320 }]).png().toBuffer();
    }
    // เหมือนผู้ให้บริการจริง: ตอบกลับเป็นภาพสัดส่วน 3:2 เสมอ
    return sharp({ create: { width: 1536, height: 1024, channels: 4, background: '#00ff00' } }).png().toBuffer();
  }
  async compose({ prompt, images }: { prompt: string; images: Buffer[] }) {
    this.composed.push({ prompt, images: images.length });
    return sharp({ create: { width: 1536, height: 1024, channels: 3, background: '#AA2211' } }).png().toBuffer();
  }
}

let db: Db;
let app: ReturnType<typeof createApp>['app'];
let cfg: ReturnType<typeof loadConfig>;
let adminToken = '';
let empToken = '';
const ai = new TestDesignAi();
const images = new TestImageProvider();

beforeAll(async () => {
  const admin = new pg.Client({ connectionString: DB_URL });
  await admin.connect();
  await admin.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await admin.end();
  cfg = { ...loadConfig({ ...process.env, NODE_ENV: 'test' }), databaseUrl: DB_URL, dbSchema: SCHEMA, adminUsername: 'admin', adminPassword: 'admin-pass-123', aiPerUserDailyLimitUsd: 1 };
  db = createPool(cfg);
  await migrate(db, SCHEMA);
  await migrate(db, SCHEMA); // ต้องรันซ้ำได้
  await ensureAdmin(cfg, db);
  app = createApp({ cfg, db, ai, images }).app;
});

afterAll(async () => {
  await db?.end();
});

const png = (w: number, h: number, color = '#3366cc') => sharp({ create: { width: w, height: h, channels: 3, background: color } }).png().toBuffer();

describe('auth & users', () => {
  it('health', async () => {
    const r = await request(app).get('/api/health');
    expect(r.status).toBe(200);
    expect(r.body.apiLevel).toBe(API_LEVEL);
  });

  it('unknown API route returns a coded 404 with the server API level', async () => {
    const r = await request(app).post('/api/no-such-route');
    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({ code: 'api_not_found', apiLevel: API_LEVEL });
  });

  it('feature flags endpoint is public and reflects DISABLED_MODULES', async () => {
    const r = await request(app).get('/api/features');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ disabledModules: [] });
    expect(loadConfig({ ...process.env, NODE_ENV: 'test', DISABLED_MODULES: 'stamp, unknown' }).disabledModules).toEqual(['stamp']);
  });

  it('rejects bad login and unauthenticated access', async () => {
    expect((await request(app).post('/api/auth/login').send({ username: 'admin', password: 'wrong' })).status).toBe(401);
    expect((await request(app).get('/api/projects')).status).toBe(401);
    expect((await request(app).get('/api/projects').set('Authorization', 'Bearer xyz')).status).toBe(401);
  });

  it('admin logs in, creates employee; employee cannot manage users', async () => {
    const r = await request(app).post('/api/auth/login').send({ username: 'ADMIN', password: 'admin-pass-123' });
    expect(r.status).toBe(200);
    adminToken = r.body.token;
    const c = await request(app).post('/api/users').set('Authorization', `Bearer ${adminToken}`).send({ username: 'staff1', displayName: 'พนักงาน 1', password: 'staff-pass-1', role: 'employee' });
    expect(c.status).toBe(201);
    const short = await request(app).post('/api/users').set('Authorization', `Bearer ${adminToken}`).send({ username: 'staff2', password: '123', role: 'employee' });
    expect(short.status).toBe(400);
    const l = await request(app).post('/api/auth/login').send({ username: 'staff1', password: 'staff-pass-1' });
    empToken = l.body.token;
    expect(l.body.user.role).toBe('employee');
    expect((await request(app).get('/api/users').set('Authorization', `Bearer ${empToken}`)).status).toBe(403);
  });

  it('ADMIN_RESET_PASSWORD resets the admin password from ADMIN_PASSWORD; CORS origins ignore trailing slash', async () => {
    expect(await resetAdminPassword({ ...cfg, adminPassword: 'new-admin-pass-1' }, db)).toBe(false); // ปิดอยู่ = ไม่ทำอะไร
    expect(await resetAdminPassword({ ...cfg, adminResetPassword: true, adminPassword: 'new-admin-pass-1' }, db)).toBe(true);
    expect((await request(app).post('/api/auth/login').send({ username: 'admin', password: 'admin-pass-123' })).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ username: 'admin', password: 'new-admin-pass-1' })).status).toBe(200);
    await resetAdminPassword({ ...cfg, adminResetPassword: true }, db); // คืนค่าเดิมให้เทสต์อื่น
    const env = { ...process.env, NODE_ENV: 'test', ADMIN_RESET_PASSWORD: 'TRUE', CORS_ORIGINS: 'https://a.onrender.com/ , https://b.example' };
    const c = loadConfig(env);
    expect(c.adminResetPassword).toBe(true);
    expect(c.corsOrigins).toEqual(['https://a.onrender.com', 'https://b.example']);
    expect(loadConfig({ ...process.env, NODE_ENV: 'test' }).adminResetPassword).toBe(false);
    // ค่าที่วางมาพร้อมช่องว่าง/ขึ้นบรรทัด ต้องไม่ทำให้เข้าสู่ระบบไม่ได้
    const pasted = loadConfig({ ...process.env, NODE_ENV: 'test', ADMIN_USERNAME: ' Admin \n', ADMIN_PASSWORD: ' new-admin-pass-2\n' });
    expect(pasted.adminUsername).toBe('admin');
    expect(pasted.adminPassword).toBe('new-admin-pass-2');
    expect(await resetAdminPassword({ ...cfg, adminResetPassword: true, adminUsername: pasted.adminUsername, adminPassword: pasted.adminPassword }, db)).toBe(true);
    expect((await request(app).post('/api/auth/login').send({ username: 'admin', password: 'new-admin-pass-2' })).status).toBe(200);
    await resetAdminPassword({ ...cfg, adminResetPassword: true }, db);
  });

  it('deactivated user token stops working immediately', async () => {
    const c = await request(app).post('/api/users').set('Authorization', `Bearer ${adminToken}`).send({ username: 'temp', password: 'temp-pass-1', role: 'employee' });
    const t = (await request(app).post('/api/auth/login').send({ username: 'temp', password: 'temp-pass-1' })).body.token;
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${t}`)).status).toBe(200);
    await request(app).patch(`/api/users/${c.body.user.id}`).set('Authorization', `Bearer ${adminToken}`).send({ active: false });
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${t}`)).status).toBe(401);
  });
});

let photoId = '';
let logoId = '';

describe('assets (upload validation)', () => {
  it('accepts real images and records size', async () => {
    const r = await request(app).post('/api/assets').set('Authorization', `Bearer ${empToken}`).field('kind', 'image').attach('file', await png(1200, 800), 'photo.png');
    expect(r.status).toBe(201);
    expect([r.body.asset.width, r.body.asset.height]).toEqual([1200, 800]);
    photoId = r.body.asset.id;
    const f = await request(app).get(`/api/assets/${photoId}/file`).set('Authorization', `Bearer ${empToken}`);
    expect(f.headers['content-type']).toBe('image/png');
    expect((await request(app).get(`/api/assets/${photoId}/thumb`).set('Authorization', `Bearer ${empToken}`)).status).toBe(200);
  });

  it('stores shop frames / backgrounds / outfits in their own library (migration 002)', async () => {
    for (const kind of ['frame', 'background', 'outfit']) {
      const r = await request(app).post('/api/assets').set('Authorization', `Bearer ${empToken}`).field('kind', kind).attach('file', await png(300, 200), `${kind}.png`);
      expect(r.status, kind).toBe(201);
      const list = await request(app).get(`/api/assets?kind=${kind}`).set('Authorization', `Bearer ${empToken}`);
      expect(list.body.assets.map((a: { kind: string }) => a.kind)).toEqual([kind]);
    }
    const bad = await request(app).post('/api/assets').set('Authorization', `Bearer ${empToken}`).field('kind', 'virus').attach('file', await png(10, 10), 'x.png');
    expect(bad.status).toBe(400);
  });

  it('accepts safe SVG logo, rejects scripts and executables disguised as images', async () => {
    const ok = await request(app).post('/api/assets').set('Authorization', `Bearer ${empToken}`).field('kind', 'logo').attach('file', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="#102A43"/></svg>'), 'logo.svg');
    expect(ok.status).toBe(201);
    expect(ok.body.asset.width).toBe(200);
    logoId = ok.body.asset.id;
    const bad = await request(app).post('/api/assets').set('Authorization', `Bearer ${empToken}`).field('kind', 'logo').attach('file', Buffer.from('<svg><script>alert(1)</script></svg>'), 'x.svg');
    expect(bad.status).toBe(422);
    const exe = await request(app).post('/api/assets').set('Authorization', `Bearer ${empToken}`).field('kind', 'image').attach('file', Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff'), 'virus.png');
    expect(exe.status).toBe(415);
  });

  it('accepts TTF fonts into font library and parses family', async () => {
    const r = await request(app).post('/api/assets').set('Authorization', `Bearer ${empToken}`).field('kind', 'font').attach('file', fs.readFileSync(FONT), 'Prompt-Regular.ttf');
    expect(r.status).toBe(201);
    expect(r.body.asset.fontFamily).toBe('Prompt');
    const notFont = await request(app).post('/api/assets').set('Authorization', `Bearer ${empToken}`).field('kind', 'font').attach('file', await png(10, 10), 'fake.ttf');
    expect(notFont.status).toBe(415);
    const list = await request(app).get('/api/assets?kind=font').set('Authorization', `Bearer ${empToken}`);
    expect(list.body.assets).toHaveLength(1);
  });
});

describe('projects', () => {
  let id = '';
  let updatedAt = '';
  it('creates with auto job number, saves revisions, duplicates', async () => {
    const doc = createEmptyDocument('ป้ายทดสอบ', 2400, 1200, 100);
    const c = await request(app).post('/api/projects').set('Authorization', `Bearer ${empToken}`).send({ name: 'ป้ายทดสอบ', customerName: 'ร้านนัฐภรณ์', document: doc });
    expect(c.status).toBe(201);
    expect(c.body.jobNo).toMatch(/^NT-\d{4}-0001$/);
    id = c.body.id;
    const g = await request(app).get(`/api/projects/${id}`).set('Authorization', `Bearer ${empToken}`);
    expect(g.body.project.document.size.widthMm).toBe(2400);
    updatedAt = g.body.project.updatedAt;
    doc.name = 'แก้ไขแล้ว';
    const u = await request(app).put(`/api/projects/${id}`).set('Authorization', `Bearer ${empToken}`).send({ document: doc, status: 'waiting_production', baseUpdatedAt: updatedAt });
    expect(u.body.revision).toBe(true);
    // autosave ภายใน 10 นาทีไม่สร้าง revision ใหม่
    const a = await request(app).put(`/api/projects/${id}`).set('Authorization', `Bearer ${empToken}`).send({ document: doc, autosave: true });
    expect(a.body.revision).toBe(false);
    const revs = await request(app).get(`/api/projects/${id}/revisions`).set('Authorization', `Bearer ${empToken}`);
    expect(revs.body.revisions).toHaveLength(2);
    const old = await request(app).get(`/api/projects/${id}/revisions/${revs.body.revisions[1].id}`).set('Authorization', `Bearer ${empToken}`);
    expect(old.body.document.name).toBe('ป้ายทดสอบ');
    const d = await request(app).post(`/api/projects/${id}/duplicate`).set('Authorization', `Bearer ${empToken}`);
    expect(d.body.jobNo).toMatch(/-0002$/);
    const list = await request(app).get('/api/projects?status=waiting_production').set('Authorization', `Bearer ${empToken}`);
    expect(list.body.projects.map((p: { id: string }) => p.id)).toEqual([id]);
    const search = await request(app).get(`/api/projects?q=${encodeURIComponent('นัฐภรณ์')}`).set('Authorization', `Bearer ${empToken}`);
    expect(search.body.projects.length).toBe(2);
  });

  it('detects edit conflicts', async () => {
    const r = await request(app).put(`/api/projects/${id}`).set('Authorization', `Bearer ${empToken}`).send({ name: 'x', baseUpdatedAt: updatedAt });
    expect(r.status).toBe(409);
  });

  it('rejects invalid documents', async () => {
    const r = await request(app).post('/api/projects').set('Authorization', `Bearer ${empToken}`).send({ name: 'x', document: { size: { widthMm: -1 } } });
    expect(r.status).toBe(400);
  });

  it('templates: built-in list and save custom', async () => {
    const t = await request(app).get('/api/templates').set('Authorization', `Bearer ${empToken}`);
    expect(t.body.builtin.length).toBeGreaterThanOrEqual(11);
    const one = await request(app).get('/api/templates/memorial-portrait').set('Authorization', `Bearer ${empToken}`);
    expect(one.body.template.document.layers.length).toBeGreaterThan(1);
    const s = await request(app).post('/api/templates').set('Authorization', `Bearer ${empToken}`).send({ name: 'แม่แบบของฉัน', category: 'vinyl', document: createEmptyDocument('x', 100, 100) });
    expect(s.status).toBe(201);
    const back = await request(app).get(`/api/templates/${s.body.id}`).set('Authorization', `Bearer ${empToken}`);
    expect(back.body.template.name).toBe('แม่แบบของฉัน');
  });
});

describe('AI design pipeline', () => {
  it('builds layered documents, keeps customer text exact, does not send photos unless allowed, adds no-text background', async () => {
    const r = await request(app)
      .post('/api/ai/design')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ prompt: 'ป้ายต้อนรับ', widthMm: 2400, heightMm: 1200, dpi: 100, variants: 1, requiredTexts: ['ยินดีต้อนรับที่นี่'], photos: [photoId], logos: [logoId], allowGeneratedBackground: true });
    expect(r.status).toBe(200);
    const doc = r.body.variants[0].document;
    const texts = doc.layers.filter((l: { type: string }) => l.type === 'text').map((l: { text: string }) => l.text);
    expect(texts).toContain('ยินดีต้อนรับที่นี่');
    expect(r.body.variants[0].restoredTexts).toBe(1);
    const roles = doc.layers.map((l: { role: string }) => l.role);
    expect(roles).toContain('background');
    expect(roles).toContain('photo');
    // รูปบุคคลไม่ถูกส่งให้ AI (sendPhotosToAi=false) แต่โลโก้ส่งได้
    expect(ai.lastRequest!.images.some((i) => i.label.includes(photoId))).toBe(false);
    expect(images.prompts[0]).toContain('no text');
  });

  it('enforces the per-user daily AI budget', async () => {
    // วงเงินต่อคน $1 → หลังใช้ไปแล้วรอบก่อน (~$0.33) เรียกซ้ำจนเกิน
    let status = 200;
    for (let i = 0; i < 5 && status === 200; i++) {
      status = (await request(app).post('/api/ai/design').set('Authorization', `Bearer ${empToken}`).send({ prompt: 'ทดสอบงบ', widthMm: 1000, heightMm: 1000, dpi: 100, variants: 1, requiredTexts: ['ทดสอบ'], allowGeneratedBackground: true })).status;
    }
    expect(status).toBe(429);
    const s = await request(app).get('/api/ai/status').set('Authorization', `Bearer ${empToken}`);
    expect(s.body.usage.myTodayUsd).toBeGreaterThan(0.5);
  });

  it('AI region edit touches only selected layers and never changes customer text', async () => {
    const doc = createEmptyDocument('x', 1000, 500);
    doc.requiredTexts = ['ข้อความลูกค้า'];
    doc.layers.push({ id: 't1', name: 'a', role: 'text', type: 'text', text: 'ข้อความลูกค้า', x: 10, y: 10, width: 500, height: 50, rotation: 0, opacity: 1, locked: false, visible: true, flipX: false, flipY: false, fontFamily: 'Sarabun', fontSize: 40, fontWeight: 400, fontStyle: 'normal', fill: '#000000', textAlign: 'center', lineHeight: 1.2, charSpacing: 0, underline: false, strokes: [], curve: 0 });
    doc.layers.push({ id: 'not-selected', name: 'b', role: 'graphic', type: 'shape', shape: 'rect', x: 100, y: 100, width: 10, height: 10, rotation: 0, opacity: 1, locked: false, visible: true, flipX: false, flipY: false, fill: '#123456', stroke: null, strokeWidth: 0, strokeDash: null, cornerRadius: 0 });
    const r = await request(app).post('/api/ai/edit').set('Authorization', `Bearer ${adminToken}`).send({ document: doc, selectedIds: ['t1'], instruction: 'เปลี่ยนเป็นสีแดง' });
    expect(r.status).toBe(200);
    const t1 = r.body.document.layers.find((l: { id: string }) => l.id === 't1');
    expect(t1.fill).toBe('#FF0000');
    expect(t1.text).toBe('ข้อความลูกค้า');
    expect(r.body.document.layers.find((l: { id: string }) => l.id === 'not-selected').fill).toBe('#123456');
    expect(r.body.warnings.length).toBe(2);
  });

  it('refuses AI inpaint on preserve-original photos; outpaint keeps original pixels', async () => {
    const no = await request(app).post('/api/ai/image-edit').set('Authorization', `Bearer ${adminToken}`).send({ assetId: photoId, mode: 'inpaint', preserveOriginal: true, mask: 'data:image/png;base64,AAAA' });
    expect(no.status).toBe(409);
    const out = await request(app).post('/api/ai/image-edit').set('Authorization', `Bearer ${adminToken}`).send({ assetId: photoId, mode: 'outpaint', preserveOriginal: true, extend: { top: 0, right: 300, bottom: 0, left: 300 } });
    expect(out.status).toBe(201);
    expect([out.body.asset.width, out.body.asset.height]).toEqual([1800, 800]);
    const f = await request(app).get(`/api/assets/${out.body.asset.id}/file`).set('Authorization', `Bearer ${adminToken}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    const { data, info } = await sharp(f.body as Buffer).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
    expect(at(900, 400)).toEqual([0x33, 0x66, 0xcc]); // ต้นฉบับ
    expect(at(10, 400)).toEqual([0, 255, 0]); // ส่วนที่ AI เติม
  });

  it('AI inpaint changes only the painted area and keeps original pixels elsewhere', async () => {
    // mask: ซ้ายโปร่งใส (ให้ AI แก้) · ขวาทึบ (คงเดิม) — ขนาดต่างจากภาพเพื่อทดสอบการย่อขยาย mask
    const mraw = Buffer.alloc(600 * 400 * 4);
    for (let y = 0; y < 400; y++) for (let x = 0; x < 600; x++) mraw[(y * 600 + x) * 4 + 3] = x < 300 ? 0 : 255;
    const mask = await sharp(mraw, { raw: { width: 600, height: 400, channels: 4 } }).png().toBuffer();
    const r = await request(app).post('/api/ai/image-edit').set('Authorization', `Bearer ${adminToken}`).send({ assetId: photoId, mode: 'inpaint', prompt: 'ฉากหลังสีเขียว', mask: `data:image/png;base64,${mask.toString('base64')}` });
    expect(r.status).toBe(201);
    expect([r.body.asset.width, r.body.asset.height]).toEqual([1200, 800]);
    const f = await request(app).get(`/api/assets/${r.body.asset.id}/file`).set('Authorization', `Bearer ${adminToken}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    const { data, info } = await sharp(f.body as Buffer).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
    expect(at(100, 400)).toEqual([0, 255, 0]); // พื้นที่ที่ระบาย → ผล AI
    expect(at(1100, 400)).toEqual([0x33, 0x66, 0xcc]); // นอกพื้นที่ → พิกเซลต้นฉบับ
  });
});

describe('AI sign image design (in-app)', () => {
  beforeEach(async () => {
    // การทดสอบก่อนหน้าใช้งบรายวันต่อคนจนเต็ม (429 = ระบบจำกัดค่าใช้จ่ายทำงาน) — เริ่มนับใหม่สำหรับชุดนี้
    await db.query(`DELETE FROM ${SCHEMA}.ai_usage`);
  });
  it('generates a realistic sign image; references are sent only when the user opts in', async () => {
    const before = images.composed.length;
    const a = await request(app).post('/api/ai/sign-design').set('Authorization', `Bearer ${empToken}`).send({ prompt: 'Create ONE finished, print-ready design for a vinyl banner, aspect ratio exactly 5:1', widthMm: 2000, heightMm: 400, referenceAssetIds: [photoId] });
    expect(a.status).toBe(201);
    expect(a.body.referencesSent).toBe(0);
    expect(images.composed[before]!.images).toBe(0);
    const b = await request(app).post('/api/ai/sign-design').set('Authorization', `Bearer ${empToken}`).send({ prompt: 'Create ONE finished, print-ready design for a vinyl banner, aspect ratio exactly 5:1', widthMm: 2000, heightMm: 400, referenceAssetIds: [photoId], sendReferences: true });
    expect(b.status).toBe(201);
    expect(b.body.referencesSent).toBe(1);
    expect(b.body.asset.kind).toBe('generated');
    // ป้าย 5:1 แต่ AI ทำได้ 3:2 → สั่งวางงานในแถบกลาง แล้วครอปแถบนั้นให้สัดส่วนเท่าป้าย
    expect(images.composed.at(-1)!.prompt).toContain('horizontal band');
    expect([b.body.asset.width, b.body.asset.height]).toEqual([1536, 307]);
    // ป้ายยาว → ลบตัวอักษรโดยต่อขอบให้เป็น 3:2 ก่อนส่ง แล้วตัดกลับขนาดเดิม
    const wide = await request(app).post('/api/ai/remove-text').set('Authorization', `Bearer ${empToken}`).send({ assetId: b.body.asset.id });
    expect(wide.status).toBe(201);
    expect([wide.body.asset.width, wide.body.asset.height]).toEqual([1536, 307]);
    expect(images.editSizes.at(-1)).toEqual([1536, 1024]);
    // ลบตัวอักษร → ขนาดเท่าภาพต้นแบบเสมอ (เทียบตำแหน่งตัวอักษรได้)
    const c = await request(app).post('/api/ai/remove-text').set('Authorization', `Bearer ${empToken}`).send({ assetId: photoId });
    expect(c.status).toBe(201);
    expect([c.body.asset.width, c.body.asset.height]).toEqual([1200, 800]);
    expect(images.editPrompts.at(-1)).toContain('remove ALL text');
    const usage = await db.query(`SELECT operation, ok FROM ${SCHEMA}.ai_usage WHERE operation IN ('sign-design', 'remove-text') ORDER BY id`);
    expect(usage.rows.map((r) => r.operation)).toEqual(['sign-design', 'sign-design', 'remove-text', 'remove-text']);
  });

  it('AI layer edit replaces image content but never redraws protected portraits', async () => {
    const no = await request(app).post('/api/ai/layer-edit').set('Authorization', `Bearer ${adminToken}`).send({ assetId: photoId, prompt: 'เปลี่ยนเป็นโทนเขียว', preserveOriginal: true });
    expect(no.status).toBe(409);
    const ok = await request(app).post('/api/ai/layer-edit').set('Authorization', `Bearer ${empToken}`).send({ assetId: photoId, prompt: 'เปลี่ยนเป็นโทนเขียว', kind: 'element' });
    expect(ok.status).toBe(201);
    expect([ok.body.asset.width, ok.body.asset.height]).toEqual([1200, 800]);
    expect(images.editPrompts.at(-1)).toContain('pure white');
    expect(images.editPrompts.at(-1)).toContain('Do not add any text');
  });
});

describe('AI portrait edits (face always original pixels)', () => {
  beforeEach(async () => {
    await db.query(`DELETE FROM ${SCHEMA}.ai_usage`);
  });
  const fileOf = async (id: string) => {
    const f = await request(app).get(`/api/assets/${id}/file`).set('Authorization', `Bearer ${empToken}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    return sharp(f.body as Buffer).raw().toBuffer({ resolveWithObject: true });
  };

  it('refuses to send a customer photo without consent, and needs an outfit choice', async () => {
    const no = await request(app).post('/api/ai/portrait').set('Authorization', `Bearer ${empToken}`).send({ assetId: photoId, task: 'colorize' });
    expect(no.status).toBe(400);
    expect(no.body.error).toContain('ยินยอมส่งรูป');
    const noOutfit = await request(app).post('/api/ai/portrait').set('Authorization', `Bearer ${empToken}`).send({ assetId: photoId, task: 'outfit', sendPhotosToAi: true });
    expect(noOutfit.status).toBe(400);
    const usage = await db.query(`SELECT count(*)::int AS n FROM ${SCHEMA}.ai_usage`);
    expect(usage.rows[0].n).toBe(0);
  });

  it('colorize keeps the original brightness of every pixel (AI adds colour only)', async () => {
    // ภาพขาวดำไล่ระดับ
    const W = 300;
    const H = 200;
    const raw = Buffer.alloc(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.fill(80 + Math.round((x / W) * 120), (y * W + x) * 3, (y * W + x) * 3 + 3);
    const up = await request(app).post('/api/assets').set('Authorization', `Bearer ${empToken}`).field('kind', 'image').attach('file', await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer(), 'bw.png');
    expect(up.status).toBe(201);
    const r = await request(app).post('/api/ai/portrait').set('Authorization', `Bearer ${empToken}`).send({ assetId: up.body.asset.id, task: 'colorize', sendPhotosToAi: true });
    expect(r.status).toBe(201);
    expect(images.editPrompts.at(-1)).toContain('Colorize');
    const { data, info } = await fileOf(r.body.asset.id);
    expect([info.width, info.height]).toEqual([W, H]);
    for (const x of [10, 150, 290]) {
      const i = (100 * W + x) * info.channels;
      const y = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
      expect(Math.abs(y - raw[(100 * W + x) * 3]!)).toBeLessThanOrEqual(3);
      expect(data[i + 1]!).toBeGreaterThan(data[i]!); // มีสี (ผลทดสอบ AI เป็นสีเขียว)
    }
    const usage = await db.query(`SELECT operation, ok FROM ${SCHEMA}.ai_usage`);
    expect(usage.rows).toEqual([{ operation: 'portrait-colorize', ok: true }]);
  });

  it('object cutout uses AI only for the outline and keeps original object pixels', async () => {
    const r = await request(app).post('/api/ai/portrait').set('Authorization', `Bearer ${empToken}`).send({ assetId: photoId, task: 'cutout', subject: 'กล่องสินค้า', sendPhotosToAi: true });
    expect(r.status).toBe(201);
    expect(images.editPrompts.at(-1)).toContain('pure green');
    const { data, info } = await fileOf(r.body.asset.id);
    expect(info.channels).toBe(4);
    const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)];
    expect(at(600, 400)).toEqual([0x33, 0x66, 0xcc, 255]); // วัตถุ = พิกเซลต้นฉบับ
    expect(at(20, 20)[3]).toBe(0); // ฉาก → โปร่งใส
  });

  it('outfit keep-mask protects everything above the neck line', () => {
    const W = 200;
    const H = 300;
    const matte = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const head = ((x - 100) / 25) ** 2 + ((y - 70) / 34) ** 2 <= 1;
        const body = y > 112 && Math.abs(x - 100) < 75;
        if (head || body) matte[y * W + x] = 255;
      }
    const k = keepMaskFromMatte(matte, W, H)!;
    expect(k).not.toBeNull();
    for (let y = 0; y <= 104; y++) expect(k.mask[y * W + 100]).toBe(255); // ยอดศีรษะถึงคาง
    expect(k.mask[(H - 1) * W + 100]).toBe(0);
    expect(keepMaskFromMatte(new Uint8Array(W * H), W, H)).toBeNull();
  });
});

describe('AI settings in the app (admin enters API keys)', () => {
  const KEY = `sk-test-${'a'.repeat(30)}WXYZ`;
  let cfg2: typeof cfg;
  let app2: ReturnType<typeof createApp>['app'];
  let ctx2: ReturnType<typeof createApp>['ctx'];
  beforeAll(() => {
    cfg2 = { ...cfg, openaiApiKey: '', geminiApiKey: '', anthropicApiKey: '', imageProvider: 'none', layoutProvider: 'none' };
    ({ app: app2, ctx: ctx2 } = createApp({ cfg: cfg2, db, ai: null, images: null }));
  });
  afterAll(async () => {
    await db.query(`DELETE FROM ${SCHEMA}.app_settings`);
  });

  it('only admins can read or change AI settings', async () => {
    expect((await request(app2).get('/api/admin/ai-settings').set('Authorization', `Bearer ${empToken}`)).status).toBe(403);
    expect((await request(app2).put('/api/admin/ai-settings').set('Authorization', `Bearer ${empToken}`).send({ keys: { openai: KEY } })).status).toBe(403);
    const g = await request(app2).get('/api/admin/ai-settings').set('Authorization', `Bearer ${adminToken}`);
    expect(g.status).toBe(200);
    expect(g.body.keys.openai.source).toBe('none');
    expect(g.body.active.image).toBeNull();
  });

  it('rejects a ChatGPT password or a key of the wrong provider and saves nothing', async () => {
    const bad = await request(app2).put('/api/admin/ai-settings').set('Authorization', `Bearer ${adminToken}`).send({ keys: { openai: 'my-chatgpt-password-123456' } });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain('sk-');
    const wrong = await request(app2).put('/api/admin/ai-settings').set('Authorization', `Bearer ${adminToken}`).send({ keys: { gemini: KEY } });
    expect(wrong.status).toBe(400);
    expect((await db.query(`SELECT count(*)::int AS n FROM ${SCHEMA}.app_settings`)).rows[0].n).toBe(0);
  });

  it('stores the key encrypted, never sends it back, and turns AI on without a restart', async () => {
    const r = await request(app2).put('/api/admin/ai-settings').set('Authorization', `Bearer ${adminToken}`).send({ keys: { openai: KEY } });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain(KEY);
    expect(r.body.keys.openai).toMatchObject({ source: 'app', hint: '…WXYZ' });
    expect(r.body.active.image).toMatchObject({ name: 'openai' });
    expect(r.body.active.layout).toMatchObject({ provider: 'openai' });
    // ในฐานข้อมูลเป็นข้อมูลเข้ารหัส ไม่ใช่ข้อความ Key
    const row = (await db.query(`SELECT secret FROM ${SCHEMA}.app_settings WHERE name = 'openai_api_key'`)).rows[0];
    expect(row.secret.includes(Buffer.from(KEY))).toBe(false);
    expect(decryptSecret(cfg2, row.secret)).toBe(KEY);
    const st = await request(app2).get('/api/ai/status').set('Authorization', `Bearer ${empToken}`);
    expect(st.body.imageProvider.configured).toBe(true);
    const g = await request(app2).get('/api/admin/ai-settings').set('Authorization', `Bearer ${adminToken}`);
    expect(JSON.stringify(g.body)).not.toContain(KEY);
    const audit = await db.query(`SELECT target FROM ${SCHEMA}.audit_log WHERE action = 'ai.key.set'`);
    expect(audit.rows.map((x) => x.target)).toContain('openai');
    expect(JSON.stringify(audit.rows)).not.toContain(KEY);
    // เปลี่ยนกุญแจเข้ารหัส → อ่านไม่ได้ ต้องใส่ใหม่ (ไม่ล้ม)
    const ov = await loadAiOverrides(db, { ...cfg2, settingsSecret: 'another-secret-another-secret-123' });
    expect(ov.unreadable).toEqual(['openai']);
  });

  it('can switch the image provider off and remove the key', async () => {
    const off = await request(app2).put('/api/admin/ai-settings').set('Authorization', `Bearer ${adminToken}`).send({ imageProvider: 'none' });
    expect(off.body.active.image).toBeNull();
    expect(off.body.active.layout).not.toBeNull();
    const del = await request(app2).put('/api/admin/ai-settings').set('Authorization', `Bearer ${adminToken}`).send({ keys: { openai: null }, imageProvider: 'auto' });
    expect(del.body.keys.openai.source).toBe('none');
    expect(del.body.active.layout).toBeNull();
    expect(ctx2.images).toBeNull();
    const t = await request(app2).post('/api/admin/ai-settings/test').set('Authorization', `Bearer ${adminToken}`).send({ name: 'openai' });
    expect(t.status).toBe(400);
  });
});

describe('image processing & print export', () => {
  it('upscales without AI and stores a new asset', async () => {
    const r = await request(app).post('/api/image/process').set('Authorization', `Bearer ${empToken}`).send({ assetId: photoId, ops: [{ op: 'upscale', factor: 2 }, { op: 'sharpen' }] });
    expect(r.status).toBe(201);
    expect([r.body.asset.width, r.body.asset.height]).toEqual([2400, 1600]);
  });

  it('restores old photos (dust + colour cast) and rejects bad restore options', async () => {
    const ok = await request(app).post('/api/image/process').set('Authorization', `Bearer ${empToken}`).send({ assetId: photoId, ops: [{ op: 'removeDust', strength: 2, scratches: true }, { op: 'whiteBalance', strength: 0.8 }] });
    expect(ok.status).toBe(201);
    expect([ok.body.asset.width, ok.body.asset.height]).toEqual([1200, 800]);
    const bad = await request(app).post('/api/image/process').set('Authorization', `Bearer ${empToken}`).send({ assetId: photoId, ops: [{ op: 'removeDust', strength: 9 }] });
    expect(bad.status).toBe(400);
  });

  // ใช้โมเดลที่แคชไว้ใน natta-studio/models (ดาวน์โหลดตอน build) — ถ้าไม่มีจะข้าม (ไม่ดาวน์โหลดระหว่างเทสต์)
  setModelDir(path.resolve(__dirname, '../../../models'));
  it.skipIf(!fs.existsSync(mattingModelPath()))('cuts a person out with the local AI matting model via /api/image/process', async () => {
    const img = fs.readFileSync(path.resolve(__dirname, '../../../packages/engine/test/fixtures/portrait-fictional.jpg'));
    const up = await request(app).post('/api/assets').set('Authorization', `Bearer ${empToken}`).field('kind', 'image').attach('file', img, 'portrait.jpg');
    expect(up.status).toBe(201);
    const r = await request(app).post('/api/image/process').set('Authorization', `Bearer ${empToken}`).send({ assetId: up.body.asset.id, ops: [{ op: 'removeBackgroundAi' }] });
    expect(r.status).toBe(201);
    expect([r.body.asset.width, r.body.asset.height]).toEqual([384, 576]);
    const f = await request(app).get(`/api/assets/${r.body.asset.id}/file`).set('Authorization', `Bearer ${empToken}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    const { data, info } = await sharp(f.body as Buffer).raw().toBuffer({ resolveWithObject: true });
    expect(info.channels).toBe(4);
    const a = (x: number, y: number) => data[(y * info.width + x) * 4 + 3]!;
    expect(a(5, 5)).toBeLessThan(20); // ฉากหลัง → โปร่งใส
    expect(a(192, 200)).toBeGreaterThan(235); // ใบหน้า → ทึบ
  }, 60_000);

  it.skipIf(!fs.existsSync(path.resolve(__dirname, '../../../models/realesrgan-general-x4v3/real_esrgan_general_x4v3.onnx')))('upscales with the local AI model via /api/image/process', async () => {
    const img = await sharp(fs.readFileSync(path.resolve(__dirname, '../../../packages/engine/test/fixtures/portrait-fictional.jpg'))).resize(80, 120).png().toBuffer();
    const up = await request(app).post('/api/assets').set('Authorization', `Bearer ${empToken}`).field('kind', 'image').attach('file', img, 'small.png');
    expect(up.status).toBe(201);
    const r = await request(app).post('/api/image/process').set('Authorization', `Bearer ${empToken}`).send({ assetId: up.body.asset.id, ops: [{ op: 'upscaleAi', scale: 3, strength: 0.7 }] });
    expect(r.status).toBe(201);
    expect([r.body.asset.width, r.body.asset.height]).toEqual([240, 360]);
    const bad = await request(app).post('/api/image/process').set('Authorization', `Bearer ${empToken}`).send({ assetId: up.body.asset.id, ops: [{ op: 'upscaleAi', scale: 20 }] });
    expect(bad.status).toBe(400);
  }, 60_000);

  it('reads text in an image region (local OCR) and erases it', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="60"><rect width="300" height="60" fill="#0E3C8C"/><text x="20" y="40" font-family="DejaVu Sans, sans-serif" font-size="22" fill="#FFFFFF">TEL 081-234-5678</text></svg>`;
    const img = await sharp(Buffer.from(svg)).png().toBuffer();
    const up = await request(app).post('/api/assets').set('Authorization', `Bearer ${empToken}`).field('kind', 'image').attach('file', img, 'sign.png');
    expect(up.status).toBe(201);
    const r = await request(app).post('/api/image/text').set('Authorization', `Bearer ${empToken}`).send({ assetId: up.body.asset.id, rect: { x: 10, y: 10, width: 260, height: 40 } });
    expect(r.status).toBe(200);
    expect(r.body.regions[0].text.replace(/\s+/g, ' ')).toBe('TEL 081-234-5678');
    expect(r.body.regions[0].backgroundColor).toBe('#0E3C8C');
    const er = await request(app).post('/api/image/process').set('Authorization', `Bearer ${empToken}`).send({ assetId: up.body.asset.id, ops: [{ op: 'eraseRegions', rects: [r.body.regions[0].ink] }] });
    expect(er.status).toBe(201);
    expect((await request(app).post('/api/image/text').send({ assetId: up.body.asset.id })).status).toBe(401);
  }, 120_000);

  it('vectorizes a logo into a real SVG (local tracing)', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#0E3C8C"/><circle cx="100" cy="100" r="60" fill="#F5B400"/></svg>`;
    const img = await sharp(Buffer.from(svg)).jpeg({ quality: 70 }).toBuffer();
    const up = await request(app).post('/api/assets').set('Authorization', `Bearer ${empToken}`).field('kind', 'image').attach('file', img, 'logo.jpg');
    expect(up.status).toBe(201);
    const r = await request(app).post('/api/image/vectorize').set('Authorization', `Bearer ${empToken}`).send({ assetId: up.body.asset.id, aiPrep: false, removeBackground: true });
    expect(r.status).toBe(200);
    expect(r.body.svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    expect(r.body.palette).toHaveLength(2);
    expect([r.body.width, r.body.height]).toEqual([300, 200]);
    expect((await request(app).post('/api/image/vectorize').set('Authorization', `Bearer ${empToken}`).send({ assetId: up.body.asset.id, colors: 1 })).status).toBe(400);
    expect((await request(app).post('/api/image/vectorize').send({ assetId: up.body.asset.id })).status).toBe(401);
  }, 60_000);

  it('stitches tiles server-side into CMYK JPEG and print PDF', async () => {
    const t1 = await png(100, 100, '#ff0000');
    const t2 = await png(50, 100, '#0000ff');
    const meta = { width: 150, height: 100, format: 'jpg', dpi: 150, colorMode: 'cmyk', tiles: [{ field: 'tile0', x: 0, y: 0 }, { field: 'tile1', x: 100, y: 0 }] };
    const r = await request(app).post('/api/print/export').set('Authorization', `Bearer ${empToken}`).field('meta', JSON.stringify(meta)).attach('tile0', t1, 't0.png').attach('tile1', t2, 't1.png').buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(r.status).toBe(200);
    expect(r.headers['x-color-space']).toBe('cmyk');
    const m = await sharp(r.body as Buffer).metadata();
    expect([m.width, m.height, m.space, m.density]).toEqual([150, 100, 'cmyk', 150]);

    const pdfMeta = { ...meta, format: 'pdf', colorMode: 'rgb', pdf: { trimWidthMm: 25.4, trimHeightMm: 16.9, bleedMm: 0, cropMarks: false, title: 'ทดสอบ' } };
    const p = await request(app).post('/api/print/export').set('Authorization', `Bearer ${empToken}`).field('meta', JSON.stringify(pdfMeta)).attach('tile0', t1, 't0.png').attach('tile1', t2, 't1.png').buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(p.headers['content-type']).toBe('application/pdf');
    const doc = await PDFDocument.load(p.body as Buffer);
    expect(doc.getPageCount()).toBe(1);

    // เส้นไดคัท → spot color CutContour ใน PDF · ข้อมูลเส้นผิดรูปแบบถูกปฏิเสธ
    const cutMeta = { ...pdfMeta, pdf: { ...pdfMeta.pdf, cutPaths: [[{ op: 'M', p: [2, 2] }, { op: 'L', p: [20, 2] }, { op: 'L', p: [20, 14] }, { op: 'Z', p: [] }]] } };
    const c = await request(app).post('/api/print/export').set('Authorization', `Bearer ${empToken}`).field('meta', JSON.stringify(cutMeta)).attach('tile0', t1, 't0.png').attach('tile1', t2, 't1.png').buffer(true).parse((res, cb) => { const ch: Buffer[] = []; res.on('data', (d: Buffer) => ch.push(d)); res.on('end', () => cb(null, Buffer.concat(ch))); });
    expect(c.status).toBe(200);
    const cdoc = await PDFDocument.load(c.body as Buffer);
    expect(cdoc.getKeywords()).toContain('spot:CutContour');
    const bad = { ...pdfMeta, pdf: { ...pdfMeta.pdf, cutPaths: [[{ op: 'M', p: [1] }]] } };
    const b = await request(app).post('/api/print/export').set('Authorization', `Bearer ${empToken}`).field('meta', JSON.stringify(bad)).attach('tile0', t1, 't0.png').attach('tile1', t2, 't1.png');
    expect(b.status).toBeGreaterThanOrEqual(400);
  });
});
