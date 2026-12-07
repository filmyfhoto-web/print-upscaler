import type { ImageProcessOp, TextRegionInfo, VectorizeOutput, VectorizeParams } from '@natta/shared';
import { assets, type StoredAsset } from './assets';
import { api } from './api';
import { bridge } from './platform';

/**
 * ปรับภาพแบบถาวร (ไม่ใช้ AI สร้างภาพ) ด้วย libvips
 * - แอปเดสก์ท็อป: ประมวลผลในเครื่อง (ไม่ส่งภาพลูกค้าออกนอกเครื่อง)
 * - เว็บ: ส่งให้เซิร์ฟเวอร์ของร้านประมวลผล (ต้องเข้าสู่ระบบ)
 */
export async function processAsset(assetId: string, ops: ImageProcessOp[], name: string): Promise<StoredAsset> {
  const src = await assets.load(assetId);
  if (src.mime === 'image/svg+xml') throw new Error('ภาพ SVG เป็นเวกเตอร์ ไม่ต้องปรับความละเอียด');
  if (bridge) {
    const out = await bridge.processImage(await src.blob.arrayBuffer(), ops);
    return assets.addLocal(new Blob([out], { type: 'image/png' }), name);
  }
  if (!api.loggedIn) throw new Error('การปรับภาพในโหมดเว็บต้องเข้าสู่ระบบเซิร์ฟเวอร์ (หรือใช้แอปเดสก์ท็อป)');
  const [serverId] = Object.values(await assets.uploadLocal([assetId]));
  const info = await api.processImage(serverId ?? assetId, ops, name);
  const a = await assets.load(info.id);
  a.name = name;
  return a;
}

/**
 * ประมวลผลไฟล์ภาพที่ไม่ได้อยู่ในงาน (ประมวลผลหลายภาพ) — คืนผลเป็น PNG
 * แอปเดสก์ท็อป: ในเครื่อง · เว็บ: ส่งให้เซิร์ฟเวอร์ของร้าน แล้วลบไฟล์ชั่วคราวออกจากคลัง
 */
export async function processImageBlob(blob: Blob, name: string, ops: ImageProcessOp[]): Promise<Blob> {
  if (bridge) return new Blob([await bridge.processImage(await blob.arrayBuffer(), ops)], { type: 'image/png' });
  if (!api.loggedIn) throw new Error('การปรับภาพในโหมดเว็บต้องเข้าสู่ระบบเซิร์ฟเวอร์ (หรือใช้แอปเดสก์ท็อป)');
  const src = await api.uploadAsset(new File([blob], name, { type: blob.type }), 'image');
  try {
    const out = await api.processImage(src.id, ops, name);
    try {
      return await api.fetchAssetBlob(out.id);
    } finally {
      void api.deleteAsset(out.id).catch(() => {});
    }
  } finally {
    void api.deleteAsset(src.id).catch(() => {});
  }
}

/** อ่านข้อความ/สีในภาพด้วย OCR ในเครื่อง (แอปเดสก์ท็อป) หรือบนเซิร์ฟเวอร์ของร้าน (โหมดเว็บ) — ไม่มีค่าใช้จ่าย */
export async function analyzeImageText(assetId: string, rect?: { x: number; y: number; width: number; height: number }): Promise<TextRegionInfo[]> {
  const src = await assets.load(assetId);
  if (src.mime === 'image/svg+xml') throw new Error('ภาพ SVG เป็นเวกเตอร์ แก้ข้อความได้โดยตรง');
  if (bridge) return bridge.analyzeText(await src.blob.arrayBuffer(), rect);
  if (!api.loggedIn) throw new Error('การอ่านข้อความในโหมดเว็บต้องเข้าสู่ระบบเซิร์ฟเวอร์ (หรือใช้แอปเดสก์ท็อป)');
  return api.imageText(await ensureServerAsset(assetId), rect);
}

/** แปลงภาพเป็นเวกเตอร์ SVG — ลากเส้นในเครื่อง (แอปเดสก์ท็อป) หรือบนเซิร์ฟเวอร์ของร้าน (โหมดเว็บ) ไม่มีค่าใช้จ่าย */
export async function vectorizeAsset(assetId: string, opts: VectorizeParams): Promise<VectorizeOutput> {
  const src = await assets.load(assetId);
  if (src.mime === 'image/svg+xml') throw new Error('ภาพนี้เป็นเวกเตอร์ (SVG) อยู่แล้ว');
  if (bridge) return bridge.vectorize(await src.blob.arrayBuffer(), opts);
  if (!api.loggedIn) throw new Error('การแปลงเวกเตอร์ในโหมดเว็บต้องเข้าสู่ระบบเซิร์ฟเวอร์ (หรือใช้แอปเดสก์ท็อป)');
  return api.vectorize(await ensureServerAsset(assetId), opts);
}

/** ส่งภาพขึ้นเซิร์ฟเวอร์ (ถ้ายังเป็นไฟล์ในเครื่อง) แล้วคืน id บนเซิร์ฟเวอร์ */
export async function ensureServerAsset(assetId: string): Promise<string> {
  if (!assetId.startsWith('local_')) return assetId;
  const map = await assets.uploadLocal([assetId]);
  return map[assetId] ?? assetId;
}

/** ภาพที่ AI แก้บางส่วน / ขยายฉากหลัง (ต้องเข้าสู่ระบบ — ค่าใช้จ่ายคิดที่เซิร์ฟเวอร์) */
export async function aiImageEdit(assetId: string, body: { mode: 'inpaint' | 'outpaint'; prompt: string; mask?: string; extend?: { top: number; right: number; bottom: number; left: number }; preserveOriginal: boolean }): Promise<StoredAsset> {
  if (!api.loggedIn) throw new Error('กรุณาเข้าสู่ระบบก่อนใช้ AI');
  const id = await ensureServerAsset(assetId);
  const info = await api.aiImageEdit({ assetId: id, ...body });
  return assets.load(info.id);
}

export function assetIdFromSrc(src: string): string | null {
  return src.startsWith('asset:') ? src.slice(6) : null;
}
