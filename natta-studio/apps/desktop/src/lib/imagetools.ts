import type { ImageProcessOp, PortraitAiTask, TextRegionInfo, VectorizeOutput, VectorizeParams } from '@natta/shared';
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

/** แต่งภาพบุคคลด้วย AI จากภาพในงาน (asset) — คืนภาพใหม่ + ข้อสังเกตตามจริงจากเซิร์ฟเวอร์ */
export async function aiPortraitAsset(
  assetId: string,
  body: { task: PortraitAiTask; outfitId?: string; outfitAssetId?: string; extra?: string; subject?: string; sendPhotosToAi: boolean },
): Promise<{ asset: StoredAsset; notes: string[] }> {
  if (!api.loggedIn) throw new Error('กรุณาเข้าสู่ระบบก่อนใช้ AI (ค่าใช้จ่ายคิดที่เซิร์ฟเวอร์ของร้าน)');
  if (!body.sendPhotosToAi) throw new Error('ต้องติ๊ก "ยินยอมส่งรูปนี้ให้ AI" ก่อน');
  const id = await ensureServerAsset(assetId);
  const outfit = body.outfitAssetId ? await ensureServerAsset(body.outfitAssetId) : undefined;
  const r = await api.aiPortrait({ assetId: id, ...body, outfitAssetId: outfit });
  return { asset: await assets.load(r.asset.id), notes: r.notes };
}

/** แต่งภาพบุคคลด้วย AI จากไฟล์ (Photo Lab) — อัปโหลดชั่วคราว แล้วลบทิ้งหลังได้ผล */
export async function aiPortraitBlob(
  blob: Blob,
  name: string,
  body: { task: PortraitAiTask; outfitId?: string; outfitBlob?: Blob | null; extra?: string; subject?: string; sendPhotosToAi: boolean },
): Promise<{ blob: Blob; notes: string[] }> {
  if (!api.loggedIn) throw new Error('กรุณาเข้าสู่ระบบก่อนใช้ AI (ค่าใช้จ่ายคิดที่เซิร์ฟเวอร์ของร้าน)');
  if (!body.sendPhotosToAi) throw new Error('ต้องติ๊ก "ยินยอมส่งรูปนี้ให้ AI" ก่อน');
  const temp: string[] = [];
  try {
    const src = await api.uploadAsset(new File([blob], name, { type: blob.type || 'image/png' }), 'image');
    temp.push(src.id);
    let outfitAssetId: string | undefined;
    if (body.outfitBlob) {
      const o = await api.uploadAsset(new File([body.outfitBlob], 'outfit.png', { type: body.outfitBlob.type || 'image/png' }), 'image');
      temp.push(o.id);
      outfitAssetId = o.id;
    }
    const r = await api.aiPortrait({ assetId: src.id, task: body.task, outfitId: body.outfitId, outfitAssetId, extra: body.extra, subject: body.subject, sendPhotosToAi: true });
    temp.push(r.asset.id);
    return { blob: await api.fetchAssetBlob(r.asset.id), notes: r.notes };
  } finally {
    for (const id of temp) void api.deleteAsset(id).catch(() => {});
  }
}

export function assetIdFromSrc(src: string): string | null {
  return src.startsWith('asset:') ? src.slice(6) : null;
}
