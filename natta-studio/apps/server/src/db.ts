import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from './config';

export type Db = pg.Pool;

const here = path.dirname(fileURLToPath(import.meta.url));

/** หาโฟลเดอร์ migrations ทั้งตอนรันจาก source (tsx) และจาก dist (bundle) */
function migrationsDir(): string {
  const candidates = [path.join(here, 'migrations'), path.join(here, '..', 'src', 'migrations')];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error('ไม่พบโฟลเดอร์ migrations');
  return found;
}

export function createPool(cfg: Pick<Config, 'databaseUrl' | 'dbSchema' | 'dbSsl'>): Db {
  if (!/^[a-z_][a-z0-9_]*$/.test(cfg.dbSchema)) throw new Error('DB_SCHEMA ไม่ถูกต้อง');
  const pool = new pg.Pool({
    connectionString: cfg.databaseUrl,
    ssl: cfg.dbSsl ? { rejectUnauthorized: false } : undefined,
    max: 10,
    // ทุกการเชื่อมต่อใช้ schema ของโปรแกรมนี้เท่านั้น ไม่แตะตารางของระบบเดิม
    options: `-c search_path=${cfg.dbSchema}`,
  });
  return pool;
}

export async function migrate(db: Db, schema: string): Promise<string[]> {
  const client = await db.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock(87870001)');
    await client.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const done = new Set((await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    const dir = migrationsDir();
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = fs.readFileSync(path.join(dir, f), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
        await client.query('COMMIT');
        applied.push(f);
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`migration ${f} ล้มเหลว: ${(e as Error).message}`);
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(87870001)').catch(() => undefined);
    client.release();
  }
  return applied;
}
