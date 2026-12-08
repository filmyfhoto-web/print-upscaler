import { recommendUpscale, type UpscaleAutoResult } from '@natta/shared';

/** ตัวอย่างพิกเซลจากภาพที่โหลดแล้ว (ทำในเครื่อง ไม่ส่งรูปออกไป) แล้วให้ระบบแนะนำการตั้งค่าขยายภาพ */
export function analyseForUpscale(img: HTMLImageElement, mime: string | undefined, forceKind?: 'sign' | 'photo'): UpscaleAutoResult {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const k = Math.min(1, 256 / Math.max(W, H));
  const sw = Math.max(1, Math.round(W * k));
  const sh = Math.max(1, Math.round(H * k));
  const c1 = document.createElement('canvas');
  c1.width = sw;
  c1.height = sh;
  const g1 = c1.getContext('2d', { willReadFrequently: true })!;
  g1.imageSmoothingQuality = 'high';
  g1.drawImage(img, 0, 0, sw, sh);
  const small = g1.getImageData(0, 0, sw, sh);
  // ส่วนกลางภาพที่ขนาดจริง (ไม่ย่อ) สำหรับตรวจรอยบล็อก JPEG — เริ่มที่พิกัดหาร 8 ลงตัว ให้ตรงกับบล็อกของไฟล์
  const cw = Math.min(512, W);
  const ch = Math.min(512, H);
  const cx = Math.floor((W - cw) / 2 / 8) * 8;
  const cy = Math.floor((H - ch) / 2 / 8) * 8;
  const c2 = document.createElement('canvas');
  c2.width = cw;
  c2.height = ch;
  const g2 = c2.getContext('2d', { willReadFrequently: true })!;
  g2.imageSmoothingEnabled = false;
  g2.drawImage(img, cx, cy, cw, ch, 0, 0, cw, ch);
  const crop = g2.getImageData(0, 0, cw, ch);
  return recommendUpscale({ small, crop, mime }, forceKind);
}
