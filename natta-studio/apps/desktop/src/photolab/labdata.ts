/**
 * Photo Lab — เก็บงานในเครื่อง (local-first)
 * - การตั้งค่า: localStorage (บันทึกทุกครั้งที่เปลี่ยน)
 * - ภาพต้นฉบับ / ภาพผลจาก ChatGPT / ไฟล์ที่ร้านอัปโหลด (ฉาก ชุด กรอบ): IndexedDB — เปิดโปรแกรมใหม่งานยังอยู่
 * ภาพต้นฉบับไม่ถูกแก้ทับเลย ผลลัพธ์สร้างใหม่จากต้นฉบับทุกครั้ง
 */
import { PHOTO_LAB_DEFAULTS, isHeic, isSupportedLabFile, parsePhotoLabSettings, readImageDpi, type PhotoLabSettings } from '@natta/shared';

const LS_KEY = 'natta.photolab.v1';
export const LAB_MAX_FILES = 30;
export const LAB_MAX_BYTES = 40 * 1024 * 1024;

export function loadLabSettings(): PhotoLabSettings {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return PHOTO_LAB_DEFAULTS;
    const st = parsePhotoLabSettings(JSON.parse(raw));
    // คลังชุดใช้ภาพชุดจริงของร้านเท่านั้น: ค่าเดิมที่เลือก "ชุดลายเส้น" (id แม่แบบ) → คงชุดเดิม
    return st.outfit === 'keep' || st.outfit.startsWith('custom:') ? st : { ...st, outfit: 'keep' };
  } catch {
    return PHOTO_LAB_DEFAULTS;
  }
}
export function saveLabSettings(s: PhotoLabSettings): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(s));
  } catch {
    /* พื้นที่เต็ม — ไม่ทำให้โปรแกรมล้ม */
  }
}

// ───────────── IndexedDB ─────────────

export interface StoredLabItem {
  id: string;
  name: string;
  /** ภาพต้นฉบับ (ไม่ถูกแก้ทับ) */
  blob: Blob;
  /** ภาพที่แต่งจาก ChatGPT แล้วแนบกลับมา (ถ้ามี) */
  aiBlob: Blob | null;
  addedAt: number;
}
export interface StoredLabBlob {
  id: string;
  name: string;
  blob: Blob;
}

/** ภาพชุดจริงของร้าน (ไฟล์ภาพอยู่ใน store "blobs" ด้วย id เดียวกัน) */
export interface StoredOutfit {
  id: string;
  /** หมวดชุด (OUTFIT_CATEGORIES) */
  category: string;
  label: string;
  /** ช่องรายการชุดที่ภาพนี้เป็นตัวแทน (OUTFIT_TEMPLATES) หรือ null = ชุดอื่น ๆ ของร้าน */
  templateId: string | null;
  /** ภาพมีพื้นโปร่งใส (PNG ตัดพื้นแล้ว) → วางทับลำตัวในเครื่องได้ · ภาพทึบ = ใช้เป็นภาพอ้างอิงให้ ChatGPT */
  hasAlpha: boolean;
  addedAt: number;
}

const DB = 'natta-photolab';
type StoreName = 'items' | 'blobs' | 'outfits';
function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    // v2: เพิ่ม store "outfits" — ไม่แตะข้อมูลเดิมใน items/blobs
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = (e) => {
      const db = r.result;
      if (e.oldVersion < 1) {
        db.createObjectStore('items', { keyPath: 'id' });
        db.createObjectStore('blobs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('outfits')) db.createObjectStore('outfits', { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function op<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await idb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export const labDb = {
  listItems: () => op<StoredLabItem[]>('items', 'readonly', (s) => s.getAll() as IDBRequest<StoredLabItem[]>).then((xs) => xs.sort((a, b) => a.addedAt - b.addedAt)),
  putItem: (it: StoredLabItem) => op('items', 'readwrite', (s) => s.put(it)),
  deleteItem: (id: string) => op('items', 'readwrite', (s) => s.delete(id)),
  clearItems: () => op('items', 'readwrite', (s) => s.clear()),
  getBlob: (id: string) => op<StoredLabBlob | undefined>('blobs', 'readonly', (s) => s.get(id) as IDBRequest<StoredLabBlob | undefined>),
  putBlob: (b: StoredLabBlob) => op('blobs', 'readwrite', (s) => s.put(b)),
  deleteBlob: (id: string) => op('blobs', 'readwrite', (s) => s.delete(id)),
  listOutfits: () => op<StoredOutfit[]>('outfits', 'readonly', (s) => s.getAll() as IDBRequest<StoredOutfit[]>).then((xs) => xs.sort((a, b) => a.addedAt - b.addedAt)),
  getOutfit: (id: string) => op<StoredOutfit | undefined>('outfits', 'readonly', (s) => s.get(id) as IDBRequest<StoredOutfit | undefined>),
  putOutfit: (o: StoredOutfit) => op('outfits', 'readwrite', (s) => s.put(o)),
  async deleteOutfit(id: string) {
    await op('outfits', 'readwrite', (s) => s.delete(id));
    await op('blobs', 'readwrite', (s) => s.delete(id));
  },
};

/** ภาพมีพื้นโปร่งใสจริงหรือไม่ (พิกเซลโปร่งใสเกิน 3% ของภาพ) */
export async function detectAlpha(blob: Blob): Promise<boolean> {
  if (blob.type === 'image/jpeg') return false;
  const bmp = await createImageBitmap(blob);
  try {
    const k = Math.min(1, 200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = c.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]! < 200) n++;
    return n / (d.length / 4) > 0.03;
  } finally {
    bmp.close();
  }
}

// ───────────── สำรอง/ย้ายคลังชุดไปเครื่องอื่น ─────────────

export const OUTFIT_FILE_FORMAT = 'natta-outfits';
interface OutfitFileItem {
  category: string;
  label: string;
  templateId: string | null;
  hasAlpha: boolean;
  name: string;
  mime: string;
  data: string;
}

async function blobToBase64(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function exportOutfitLibrary(): Promise<{ blob: Blob; count: number }> {
  const list = await labDb.listOutfits();
  const items: OutfitFileItem[] = [];
  for (const o of list) {
    const b = await labDb.getBlob(o.id);
    if (!b) continue;
    items.push({ category: o.category, label: o.label, templateId: o.templateId, hasAlpha: o.hasAlpha, name: b.name, mime: b.blob.type, data: await blobToBase64(b.blob) });
  }
  return { blob: new Blob([JSON.stringify({ format: OUTFIT_FILE_FORMAT, version: 1, items })], { type: 'application/json' }), count: items.length };
}

/** ดึงภาพชุดจากคลังชุดบนเซิร์ฟเวอร์ของร้าน (ชนิด outfit — คลังเดียวกับหน้าจัดภาพบุคคล) · ข้ามภาพที่เคยดึงแล้ว */
export async function pullServerOutfits(
  list: Array<{ id: string; name: string; mime: string }>,
  fetchBlob: (id: string) => Promise<Blob>,
): Promise<number> {
  const have = new Set((await labDb.listOutfits()).map((o) => o.id));
  let n = 0;
  for (const a of list) {
    const id = `srv_${a.id}`;
    if (have.has(id) || !['image/png', 'image/jpeg', 'image/webp'].includes(a.mime)) continue;
    const blob = await fetchBlob(a.id);
    if (blob.size > LAB_MAX_BYTES) continue;
    const typed = blob.type ? blob : new Blob([blob], { type: a.mime });
    await labDb.putBlob({ id, name: a.name, blob: typed });
    await labDb.putOutfit({ id, category: 'custom', label: a.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 80), templateId: null, hasAlpha: await detectAlpha(typed).catch(() => false), addedAt: Date.now() + n });
    n++;
  }
  return n;
}

/** นำเข้าคลังชุด (เพิ่มต่อจากของเดิม ไม่ลบของเดิม) — ตรวจชนิดไฟล์ภาพทุกรายการ */
export async function importOutfitLibrary(file: Blob): Promise<number> {
  let j: { format?: unknown; items?: unknown };
  try {
    j = JSON.parse(await file.text()) as typeof j;
  } catch {
    throw new Error('ไฟล์คลังชุดไม่ถูกต้อง (ไม่ใช่ JSON)');
  }
  if (j.format !== OUTFIT_FILE_FORMAT || !Array.isArray(j.items)) throw new Error('ไม่ใช่ไฟล์คลังชุดของ NATTA');
  let n = 0;
  for (const raw of j.items as Array<Partial<OutfitFileItem>>) {
    if (!raw || typeof raw.data !== 'string' || !['image/png', 'image/jpeg', 'image/webp'].includes(String(raw.mime))) continue;
    const bin = atob(raw.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (bytes.length > LAB_MAX_BYTES) continue;
    const id = `local_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const blob = new Blob([bytes], { type: raw.mime });
    await labDb.putBlob({ id, name: String(raw.name ?? 'outfit').slice(0, 120), blob });
    await labDb.putOutfit({
      id,
      category: String(raw.category ?? 'custom').slice(0, 40),
      label: String(raw.label ?? 'ชุดของร้าน').slice(0, 80),
      templateId: typeof raw.templateId === 'string' ? raw.templateId.slice(0, 60) : null,
      hasAlpha: raw.hasAlpha === true,
      addedAt: Date.now() + n,
    });
    n++;
  }
  return n;
}

// ───────────── อ่านไฟล์ภาพ ─────────────

// ───────────── HEIC (ไฟล์จาก iPhone) ─────────────

interface HeifImage {
  get_width(): number;
  get_height(): number;
  display(img: ImageData, cb: (out: ImageData | null) => void): void;
}
interface Libheif {
  HeifDecoder: new () => { decode(data: Uint8Array): HeifImage[] };
}
type LibheifFactory = (opts: { wasmBinary: ArrayBuffer; onRuntimeInitialized?: () => void }) => unknown;

let heifPromise: Promise<Libheif> | null = null;
/**
 * libheif (LGPL-3.0, ไฟล์แยกใน public/vendor/libheif — เปลี่ยนเวอร์ชันได้เอง) โหลดเมื่อใช้ครั้งแรก
 * ทำงานด้วย WebAssembly ในเครื่อง — ไม่ส่งไฟล์ออกนอกเครื่อง
 */
function loadLibheif(): Promise<Libheif> {
  heifPromise ??= (async () => {
    const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
    const w = window as unknown as { libheif?: LibheifFactory };
    if (!w.libheif)
      await new Promise<void>((resolve, reject) => {
        const sc = document.createElement('script');
        sc.src = `${base}vendor/libheif/libheif.js`;
        sc.onload = () => resolve();
        sc.onerror = () => reject(new Error('โหลดตัวแปลง HEIC ไม่สำเร็จ'));
        document.head.appendChild(sc);
      });
    const res = await fetch(`${base}vendor/libheif/libheif.wasm`);
    if (!res.ok) throw new Error('โหลดตัวแปลง HEIC ไม่สำเร็จ');
    const wasmBinary = await res.arrayBuffer();
    return new Promise<Libheif>((resolve, reject) => {
      let mod: unknown = null;
      let ready = false;
      const done = () => {
        if (ready && mod) resolve(mod as Libheif);
      };
      try {
        const r = w.libheif!({
          wasmBinary,
          onRuntimeInitialized: () => {
            ready = true;
            done();
          },
        });
        if (r && typeof (r as Promise<unknown>).then === 'function')
          (r as Promise<unknown>).then((m) => {
            mod = m;
            ready = true;
            done();
          }, reject);
        else {
          mod = r;
          done();
        }
      } catch (e) {
        reject(e as Error);
      }
    });
  })();
  heifPromise.catch(() => (heifPromise = null));
  return heifPromise;
}

/** แปลง HEIC/HEIF เป็น JPG (ภาพแรกในไฟล์ = ภาพหลัก) */
export async function heicToJpeg(file: Blob): Promise<Blob> {
  const lib = await loadLibheif();
  const images = new lib.HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()));
  const img = images[0];
  if (!img) throw new Error('ไม่พบภาพในไฟล์');
  const w = img.get_width();
  const h = img.get_height();
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const data = g.createImageData(w, h);
  const out = await new Promise<ImageData>((resolve, reject) => img.display(data, (d) => (d ? resolve(d) : reject(new Error('ถอดรหัสภาพไม่สำเร็จ')))));
  g.putImageData(out, 0, 0);
  return new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('เข้ารหัส JPG ไม่สำเร็จ'))), 'image/jpeg', 0.95));
}

/**
 * รับไฟล์จากผู้ใช้ → Blob ที่โปรแกรมเปิดได้ (JPG/PNG/WebP)
 * HEIC/HEIF แปลงเป็น JPG ในเครื่องด้วย libheif (WebAssembly)
 */
export async function toLabBlob(file: File): Promise<{ blob: Blob; name: string }> {
  if (!isSupportedLabFile(file.name, file.type)) throw new Error(`${file.name}: ไม่รองรับไฟล์ชนิดนี้ (รองรับ JPG, JPEG, PNG, WebP, HEIC)`);
  if (file.size > LAB_MAX_BYTES) throw new Error(`${file.name}: ไฟล์ใหญ่เกิน 40 MB`);
  if (isHeic(file.name, file.type)) {
    try {
      return { blob: await heicToJpeg(file), name: file.name.replace(/\.(heic|heif)$/i, '.jpg') };
    } catch (e) {
      throw new Error(`${file.name}: แปลงไฟล์ HEIC ไม่สำเร็จ (${(e as Error)?.message ?? 'ไฟล์อาจเสีย'}) — ลองส่งออกเป็น JPG จากโทรศัพท์`);
    }
  }
  const mime = file.type || (/\.png$/i.test(file.name) ? 'image/png' : /\.webp$/i.test(file.name) ? 'image/webp' : 'image/jpeg');
  return { blob: file.type ? file : new Blob([file], { type: mime }), name: file.name };
}

export interface LabImageMeta {
  width: number;
  height: number;
  /** DPI ที่ฝังในไฟล์ (null = ไฟล์ไม่ได้ระบุ) */
  dpi: number | null;
  mime: string;
  bytes: number;
  isGrayscale: boolean;
}

/** ขนาดภาพ DPI ที่ฝังไว้ และตรวจว่าเป็นภาพขาวดำหรือไม่ (สุ่มอ่านจากภาพย่อ) */
export async function readLabMeta(blob: Blob): Promise<LabImageMeta> {
  const bmp = await createImageBitmap(blob).catch(() => {
    throw new Error('เปิดไฟล์ภาพไม่ได้ (ไฟล์อาจเสีย หรือไม่ใช่รูปภาพ)');
  });
  const head = new Uint8Array(await blob.slice(0, 256 * 1024).arrayBuffer());
  const k = Math.min(1, 96 / Math.max(bmp.width, bmp.height));
  const cw = Math.max(1, Math.round(bmp.width * k));
  const ch = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, cw, ch);
  const px = g.getImageData(0, 0, cw, ch).data;
  let chroma = 0;
  let n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3]! < 128) continue;
    const r = px[i]!;
    const gg = px[i + 1]!;
    const b = px[i + 2]!;
    chroma += Math.max(r, gg, b) - Math.min(r, gg, b);
    n++;
  }
  const meta = { width: bmp.width, height: bmp.height, dpi: readImageDpi(head), mime: blob.type || 'image/jpeg', bytes: blob.size, isGrayscale: n > 0 && chroma / n < 6 };
  bmp.close();
  return meta;
}

/** อ่าน alpha mask (ย่อ) จากภาพที่ตัดฉากแล้ว สำหรับหาตำแหน่งศีรษะ */
export async function readAlphaMask(blob: Blob, maxSide = 400): Promise<{ mask: Uint8Array; width: number; height: number; natW: number; natH: number }> {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const width = Math.max(1, Math.round(bmp.width * k));
  const height = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, width, height);
  const px = g.getImageData(0, 0, width, height).data;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3]!;
  const out = { mask, width, height, natW: bmp.width, natH: bmp.height };
  bmp.close();
  return out;
}

export function labId(): string {
  return `lab_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

/** ชื่อไฟล์ผลลัพธ์ (ไม่ซ้ำกับต้นฉบับ — ต้นฉบับไม่ถูกเขียนทับ) */
export function labOutName(name: string, suffix = 'NATTA'): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80) || 'ภาพ';
  return `${base}-${suffix}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
