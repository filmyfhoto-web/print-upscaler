/**
 * ดาวน์โหลดและตรวจสอบไฟล์โมเดล AI ที่รันในเครื่อง (onnxruntime)
 *
 * - ดาวน์โหลดจาก URL ที่ตรึงเวอร์ชันไว้ แล้วตรวจ SHA-256 ก่อนใช้งานเสมอ (ไฟล์ไม่ตรง = ไม่ใช้)
 * - รองรับไฟล์ .zip (แตกเฉพาะไฟล์ที่กำหนด และตรวจ SHA-256 ของไฟล์ที่แตกออกมาด้วย)
 * - เขียนไฟล์แบบ atomic (เขียนไฟล์ชั่วคราวแล้ว rename) กันไฟล์เสียเมื่อดาวน์โหลดไม่ครบ
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

export interface ModelFile {
  /** ชื่อไฟล์ปลายทาง (และชื่อไฟล์ใน zip ถ้าเป็น zip — เทียบเฉพาะชื่อไฟล์ ไม่สนโฟลเดอร์) */
  name: string;
  sha256: string;
  bytes: number;
}

export interface ModelSpec {
  /** ใช้เป็นชื่อโฟลเดอร์ย่อย (ถ้าไม่มี subdir ไฟล์จะอยู่ที่โฟลเดอร์โมเดลโดยตรง) */
  id: string;
  name: string;
  url: string;
  /** SHA-256 / ขนาดของไฟล์ที่ดาวน์โหลด (zip หรือไฟล์โมเดลเอง) */
  sha256: string;
  bytes: number;
  /** ถ้าเป็น zip: ไฟล์ที่ต้องแตกออกมา — ไฟล์แรกคือไฟล์โมเดลหลัก */
  zipFiles?: ModelFile[];
  /** ถ้าไม่ใช่ zip: ชื่อไฟล์ที่บันทึก */
  fileName?: string;
  subdir?: boolean;
}

let modelDir = process.env.NATTA_MODEL_DIR || path.resolve(process.cwd(), 'models');
const listeners = new Set<() => void>();

/** ตั้งโฟลเดอร์เก็บไฟล์โมเดล (เซิร์ฟเวอร์: env NATTA_MODEL_DIR, แอปเดสก์ท็อป: โฟลเดอร์ userData) */
export function setModelDir(dir: string) {
  modelDir = dir;
  downloads.clear();
  for (const fn of listeners) fn();
}

export function getModelDir() {
  return modelDir;
}

/** ให้โมดูลที่แคช session ไว้ล้างแคชเมื่อเปลี่ยนโฟลเดอร์โมเดล */
export function onModelDirChange(fn: () => void) {
  listeners.add(fn);
}

function specDir(spec: ModelSpec) {
  return spec.subdir ? path.join(modelDir, spec.id) : modelDir;
}

/** path ของไฟล์โมเดลหลัก (อาจยังไม่มีไฟล์) */
export function modelPath(spec: ModelSpec) {
  return path.join(specDir(spec), spec.zipFiles ? spec.zipFiles[0]!.name : (spec.fileName ?? `${spec.id}.onnx`));
}

export function sha256(buf: Buffer) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function sha256File(p: string): Promise<string> {
  const h = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    fs.createReadStream(p)
      .on('data', (d) => h.update(d))
      .on('error', reject)
      .on('end', () => resolve());
  });
  return h.digest('hex');
}

async function fileOk(p: string, f: { sha256: string; bytes: number }) {
  return fs.existsSync(p) && fs.statSync(p).size === f.bytes && (await sha256File(p)) === f.sha256;
}

function writeAtomic(p: string, data: Buffer) {
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, p);
}

/**
 * แตกไฟล์จาก zip (รองรับแบบ stored และ deflate — พอสำหรับไฟล์โมเดล ไม่รองรับ zip64/เข้ารหัส)
 * คืน Map ชื่อไฟล์ (ไม่รวมโฟลเดอร์) → เนื้อไฟล์ เฉพาะชื่อที่ขอ
 */
export function extractZip(zip: Buffer, wanted: string[]): Map<string, Buffer> {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('ไฟล์ zip ไม่ถูกต้อง');
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('ไฟล์ zip ไม่ถูกต้อง (central directory)');
    const flags = zip.readUInt16LE(p + 8);
    const method = zip.readUInt16LE(p + 10);
    const compSize = zip.readUInt32LE(p + 20);
    const size = zip.readUInt32LE(p + 24);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const full = zip.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    const base = full.split('/').pop() ?? '';
    if (!base || !wanted.includes(base)) continue;
    if (flags & 1) throw new Error('ไม่รองรับ zip ที่เข้ารหัส');
    if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error('ไฟล์ zip ไม่ถูกต้อง (local header)');
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const raw = zip.subarray(start, start + compSize);
    const data = method === 0 ? Buffer.from(raw) : method === 8 ? zlib.inflateRawSync(raw) : null;
    if (!data) throw new Error(`ไม่รองรับการบีบอัดแบบ ${method} ใน zip`);
    if (data.length !== size) throw new Error('ไฟล์ใน zip เสียหาย');
    out.set(base, data);
  }
  return out;
}

const downloads = new Map<string, Promise<string>>();

/** ให้แน่ใจว่ามีไฟล์โมเดลที่ถูกต้อง (ดาวน์โหลด + ตรวจ SHA-256 ถ้ายังไม่มี) คืน path ของไฟล์โมเดลหลัก */
export function ensureModel(spec: ModelSpec): Promise<string> {
  let job = downloads.get(spec.id);
  if (!job) {
    job = (async () => {
      const dir = specDir(spec);
      const main = modelPath(spec);
      const files = spec.zipFiles ?? [{ name: path.basename(main), sha256: spec.sha256, bytes: spec.bytes }];
      const ok = await Promise.all(files.map((f) => fileOk(path.join(dir, f.name), f)));
      if (ok.every(Boolean)) return main;
      fs.mkdirSync(dir, { recursive: true });
      const res = await fetch(spec.url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`ดาวน์โหลดโมเดล ${spec.name} ไม่สำเร็จ (HTTP ${res.status})`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length !== spec.bytes || sha256(buf) !== spec.sha256) throw new Error(`ไฟล์โมเดล ${spec.name} ที่ดาวน์โหลดไม่ตรงกับค่า SHA-256 ที่กำหนด — ไม่ใช้งานไฟล์นี้`);
      if (!spec.zipFiles) {
        writeAtomic(main, buf);
        return main;
      }
      const got = extractZip(
        buf,
        spec.zipFiles.map((f) => f.name),
      );
      for (const f of spec.zipFiles) {
        const d = got.get(f.name);
        if (!d || d.length !== f.bytes || sha256(d) !== f.sha256) throw new Error(`ไฟล์ ${f.name} ในโมเดล ${spec.name} ไม่ตรงกับค่า SHA-256 ที่กำหนด`);
      }
      // เขียนไฟล์ประกอบก่อน ไฟล์หลักทีหลัง
      for (const f of [...spec.zipFiles].reverse()) writeAtomic(path.join(dir, f.name), got.get(f.name)!);
      return main;
    })().catch((e) => {
      downloads.delete(spec.id);
      throw e;
    });
    downloads.set(spec.id, job);
  }
  return job;
}

type OrtModule = typeof import('onnxruntime-node');
type Session = import('onnxruntime-node').InferenceSession;
export type LoadedModel = { ort: OrtModule; sess: Session };

/** โหลด session ของโมเดล (แคชไว้ต่อโมเดล ล้างเมื่อเปลี่ยนโฟลเดอร์) */
export function sessionLoader(spec: ModelSpec): () => Promise<LoadedModel> {
  let session: Promise<LoadedModel> | null = null;
  onModelDirChange(() => {
    session = null;
  });
  return () => {
    if (!session) {
      session = (async () => {
        const file = await ensureModel(spec);
        const ort = (await import('onnxruntime-node')) as OrtModule;
        const sess = await ort.InferenceSession.create(file, { graphOptimizationLevel: 'all' });
        return { ort, sess };
      })().catch((e) => {
        session = null;
        throw e;
      });
    }
    return session;
  };
}

/** คิวงานทีละงาน (กันหน่วยความจำเต็มเมื่อมีหลายคำขอพร้อมกันบนเซิร์ฟเวอร์เล็ก ๆ) */
export function serialQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };
}
