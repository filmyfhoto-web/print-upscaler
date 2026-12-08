import type { EmbeddedAsset } from '@natta/shared';
import { api } from './api';

/**
 * คลังไฟล์ภาพที่เปิดอยู่ในโปรแกรม
 * - asset ของเซิร์ฟเวอร์ (a_xxx) ดึงเมื่อใช้ครั้งแรกแล้วเก็บไว้
 * - asset ในเครื่อง (local_xxx) มาจากไฟล์ที่ลาก/วาง หรือไฟล์งาน .natta
 */
export interface StoredAsset {
  id: string;
  name: string;
  mime: string;
  blob: Blob;
  url: string;
  width: number;
  height: number;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function base64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export function imageSize(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1000, height: img.naturalHeight || 1000 });
    img.onerror = () => reject(new Error('เปิดไฟล์ภาพไม่ได้ (ไฟล์อาจเสีย หรือไม่ใช่รูปภาพ)'));
    img.src = url;
  });
}

const ALLOWED = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'image/gif'];

class AssetStore {
  private items = new Map<string, StoredAsset>();
  private pending = new Map<string, Promise<StoredAsset>>();

  async addLocal(blob: Blob, name: string, id?: string): Promise<StoredAsset> {
    if (!ALLOWED.includes(blob.type)) throw new Error(`ไม่รองรับไฟล์ชนิด ${blob.type || 'ไม่ทราบ'} (รองรับ PNG, JPG, WEBP, SVG)`);
    if (blob.type === 'image/svg+xml') {
      const text = await blob.text();
      if (/<script|\son[a-z]+\s*=|javascript:|<foreignObject/i.test(text)) throw new Error('ไฟล์ SVG มีโค้ดที่ไม่ปลอดภัย');
    }
    const assetId = id ?? `local_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const url = URL.createObjectURL(blob);
    const size = await imageSize(url);
    const a: StoredAsset = { id: assetId, name, mime: blob.type, blob, url, ...size };
    this.items.set(assetId, a);
    return a;
  }

  /** ลบไฟล์ชั่วคราวออกจากหน่วยความจำ (เฉพาะไฟล์ที่ไม่มีงานใดอ้างถึง เช่น ไฟล์ในการประมวลผลหลายภาพ) */
  release(id: string): void {
    const a = this.items.get(id);
    if (!a) return;
    URL.revokeObjectURL(a.url);
    this.items.delete(id);
  }

  get(id: string): StoredAsset | undefined {
    return this.items.get(id);
  }

  /** หาไฟล์จาก id (ดึงจากเซิร์ฟเวอร์ถ้ายังไม่มี) */
  async load(id: string): Promise<StoredAsset> {
    const hit = this.items.get(id);
    if (hit) return hit;
    let p = this.pending.get(id);
    if (!p) {
      p = (async () => {
        if (id.startsWith('local_')) throw new Error(`ไม่พบไฟล์ภาพ ${id} ในไฟล์งาน`);
        const blob = await api.fetchAssetBlob(id);
        const url = URL.createObjectURL(blob);
        const size = blob.type === 'image/svg+xml' ? await imageSize(url).catch(() => ({ width: 1000, height: 1000 })) : await imageSize(url);
        const a: StoredAsset = { id, name: id, mime: blob.type, blob, url, ...size };
        this.items.set(id, a);
        return a;
      })();
      this.pending.set(id, p);
      // ล้างรายการรอทั้งกรณีสำเร็จ/ล้มเหลว — ห้ามใช้ .finally() เปล่า ๆ (สร้าง promise ใหม่ที่ไม่มีใคร catch → unhandled rejection)
      const clear = () => void this.pending.delete(id);
      p.then(clear, clear);
    }
    return p;
  }

  /** ใช้กับ layerToObject: "asset:<id>" หรือ data URL → URL ที่วาดได้ */
  resolve = async (src: string): Promise<string> => {
    if (src.startsWith('asset:')) return (await this.load(src.slice(6))).url;
    return src;
  };

  async embed(ids: string[]): Promise<EmbeddedAsset[]> {
    const out: EmbeddedAsset[] = [];
    for (const id of ids) {
      const a = await this.load(id);
      out.push({ id, name: a.name, mime: a.mime, width: a.width, height: a.height, data: await blobToBase64(a.blob) });
    }
    return out;
  }

  async importEmbedded(list: EmbeddedAsset[]): Promise<void> {
    for (const e of list) {
      if (this.items.has(e.id)) continue;
      await this.addLocal(base64ToBlob(e.data, e.mime), e.name, e.id);
    }
  }

  /** ย้ายไฟล์ในเครื่องขึ้นคลังเซิร์ฟเวอร์ (ก่อนบันทึกงานบนคลาวด์) คืนค่า map id เก่า→ใหม่ */
  async uploadLocal(ids: string[]): Promise<Record<string, string>> {
    const map: Record<string, string> = {};
    for (const id of ids) {
      if (!id.startsWith('local_')) continue;
      const a = this.items.get(id);
      if (!a) throw new Error(`ไม่พบไฟล์ ${id}`);
      const info = await api.uploadAsset(new File([a.blob], a.name || 'image', { type: a.mime }), 'image');
      this.items.set(info.id, { ...a, id: info.id });
      map[id] = info.id;
    }
    return map;
  }
}

export const assets = new AssetStore();
