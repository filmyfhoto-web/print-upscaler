/**
 * Photo Lab — ขั้นตอนประมวลผลจริง (ไม่มี AI สร้างภาพ)
 * 1) ปรับภาพในเครื่อง: ลดนอยส์ / ลบรอย / แก้สีซีด / แสง / คม (libvips)
 * 2) ตัดคนออกจากฉาก (MODNet ในเครื่อง หรือเซิร์ฟเวอร์ของร้านในโหมดเว็บ) เมื่อเปลี่ยนฉากหรือจัดองค์ประกอบ
 * 3) หาตำแหน่งศีรษะจากรูปร่างคน (ไม่ใช่การตรวจจับใบหน้า) แล้วครอปตามขนาดงาน
 * 4) ประกอบงานพิมพ์: ฉาก + คน (พิกเซลจริง ล็อกไม่ให้ AI แก้) + ชุดของร้าน + กรอบ + ดอกไม้ + ข้อความจริง
 */
import {
  autoIdCrop,
  buildPhotoLabDocument,
  flowerCornersSvg,
  framingOf,
  needsCutout,
  photoLabLocalOps,
  type DesignDocument,
  type LabCrop,
  type LabImage,
  type PhotoLabSettings,
} from '@natta/shared';
import { assets } from '../lib/assets';
import { processImageBlob } from '../lib/imagetools';
import { renderPreview } from '../editor/export';
import { labDb, readAlphaMask } from './labdata';

export interface LabRunResult {
  doc: DesignDocument;
  preview: string;
  /** ข้อสังเกตตามจริงระหว่างประมวลผล */
  notes: string[];
  steps: string[];
}

async function asLabImage(assetId: string | null | undefined): Promise<LabImage | null> {
  if (!assetId) return null;
  try {
    const a = await assets.load(assetId);
    return { src: `asset:${a.id}`, naturalWidth: a.width, naturalHeight: a.height };
  } catch {
    return null;
  }
}

/** กรอบรอบส่วนที่ทึบของ alpha mask (พิกเซลภาพจริง) */
function alphaBox(m: { mask: Uint8Array; width: number; height: number; natW: number; natH: number }): LabCrop | null {
  let x0 = m.width;
  let y0 = m.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < m.height; y++)
    for (let x = 0; x < m.width; x++)
      if (m.mask[y * m.width + x]! >= 128) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  const sx = m.natW / m.width;
  const sy = m.natH / m.height;
  const pad = 0.04;
  const w = (x1 - x0 + 1) * sx;
  const h = (y1 - y0 + 1) * sy;
  const x = Math.max(0, x0 * sx - w * pad);
  const y = Math.max(0, y0 * sy - h * pad);
  return { x, y, width: Math.min(m.natW - x, w * (1 + 2 * pad)), height: Math.min(m.natH - y, h * (1 + pad)) };
}

export async function runLabPipeline(input: { name: string; source: Blob; settings: PhotoLabSettings; onStep?: (label: string) => void; /** ภาพต้นทางเป็นผลจาก ChatGPT (เปลี่ยนชุดแล้ว) */ usingAi?: boolean }): Promise<LabRunResult> {
  const s = input.settings;
  const notes: string[] = [];
  const steps: string[] = [];
  const step = (l: string) => {
    steps.push(l);
    input.onStep?.(l);
  };

  let work: Blob = input.source;
  const ops = photoLabLocalOps(s);
  if (ops.length) {
    step('กำลังซ่อม/ปรับแสงภาพ (ในเครื่อง)…');
    work = await processImageBlob(work, input.name, ops);
  }

  const framing = framingOf(s);
  let cut: Blob | null = null;
  if (needsCutout(s)) {
    step('กำลังตัดคนออกจากฉาก (AI ตัดฉากในเครื่อง)…');
    cut = await processImageBlob(work, input.name, [{ op: 'removeBackgroundAi' }]);
  }
  // คงฉากเดิม: ใช้ภาพเต็ม (ตัดฉากไว้หาตำแหน่งศีรษะเท่านั้น)
  const personBlob = cut && s.background.mode !== 'keep' ? cut : work;

  step('กำลังจัดองค์ประกอบ…');
  const W = s.size.widthMm;
  const H = s.size.heightMm;
  let crop: LabCrop | null = null;
  let contain = false;
  const mask = cut ? await readAlphaMask(cut) : null;
  if ((framing === 'auto' || framing === 'half') && mask) {
    const small = Math.max(W, H) <= 55; // รูปติดบัตร 1–2 นิ้ว
    const opts = framing === 'half' ? { headRatio: 0.3, topRatio: 0.1 } : small ? { headRatio: 0.7, topRatio: 0.1 } : { headRatio: 0.4, topRatio: 0.1 };
    crop = autoIdCrop(mask.mask, mask.width, mask.height, mask.natW, mask.natH, W / H, opts);
    if (!crop) notes.push('หาตำแหน่งคนในภาพไม่เจอ — ใช้กึ่งกลางภาพแทน (ปรับต่อได้ใน "เปิดในหน้าออกแบบ")');
    else notes.push('จัดตำแหน่งจากรูปร่างศีรษะ (ประมาณ ไม่ใช่การตรวจจับใบหน้า) — ตรวจก่อนพิมพ์');
  } else if (framing === 'full') {
    contain = true;
    crop = mask ? alphaBox(mask) : null;
  }

  const person = await assets.addLocal(personBlob, `${input.name}-คน.png`);
  const flowers = s.frame.flowers ? await assets.addLocal(new Blob([flowerCornersSvg(W, H)], { type: 'image/svg+xml' }), 'ดอกไม้ประดับ.svg') : null;
  const outfitId = s.outfit.startsWith('custom:') ? s.outfit.slice(7) : null;
  const backgroundImage = s.background.mode === 'custom' ? await asLabImage(s.background.customAssetId) : null;
  if (s.background.mode === 'custom' && !backgroundImage) notes.push('ยังไม่ได้อัปโหลดภาพฉากหลัง — ใช้พื้นขาว');
  // ภาพชุดจริงที่เป็นภาพทึบ (ถ่ายชุดบนไม้แขวน/หุ่น) วางทับไม่ได้ — ใช้เป็นภาพอ้างอิงให้ ChatGPT เปลี่ยนชุด
  const outfitMeta = outfitId ? await labDb.getOutfit(outfitId).catch(() => undefined) : undefined;
  const overlay = !outfitMeta || outfitMeta.hasAlpha;
  const outfit = overlay ? await asLabImage(outfitId) : null;
  if (outfit) notes.push('ชุดของร้านวางทับลำตัว — เปิดในหน้าออกแบบเพื่อลากปรับให้พอดีคอ');
  else if (outfitId && !input.usingAi) notes.push(`ชุดจริง "${outfitMeta?.label ?? ''}" เป็นภาพทึบ วางทับไม่ได้ — สร้างบรีฟ AI แนบภาพคน + ภาพชุดให้ ChatGPT แล้วแนบผลกลับมา`);

  const doc = buildPhotoLabDocument({
    name: input.name,
    settings: s,
    person: { src: `asset:${person.id}`, naturalWidth: person.width, naturalHeight: person.height },
    crop,
    contain,
    backgroundImage,
    outfit,
    frameImage: await asLabImage(s.frame.customFrameAssetId),
    flowers: flowers ? { src: `asset:${flowers.id}`, naturalWidth: flowers.width, naturalHeight: flowers.height } : null,
  });
  step('กำลังสร้างภาพตัวอย่าง…');
  const preview = await renderPreview(doc, 1400);
  return { doc, preview, notes, steps };
}
