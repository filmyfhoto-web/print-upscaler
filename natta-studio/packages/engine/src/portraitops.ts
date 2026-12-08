/**
 * ประกอบผลแต่งภาพบุคคลด้วย AI กลับเข้ากับภาพต้นฉบับ (ทำในเครื่อง/เซิร์ฟเวอร์ ไม่เรียก AI)
 * จุดประสงค์: ให้ส่วนที่ "ต้องเป็นของจริง" (ใบหน้า ศีรษะ วัตถุ) เป็นพิกเซลต้นฉบับเสมอ
 */
import sharp from 'sharp';

export interface RawRgb {
  data: Buffer;
  width: number;
  height: number;
}

/** อ่านภาพเป็น RGB 3 ช่อง (หมุนตาม EXIF, พื้นโปร่งใส → ขาว) */
export async function readRgb(input: Buffer): Promise<RawRgb> {
  const { data, info } = await sharp(input, { limitInputPixels: false })
    .rotate()
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** ย่อ/ขยายผล AI ให้เท่าภาพต้นฉบับพอดี (RGB 3 ช่อง) */
export async function resizeRgbTo(input: Buffer, width: number, height: number): Promise<Buffer> {
  return sharp(input).flatten({ background: '#ffffff' }).resize(width, height, { fit: 'fill', kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
}

/** ผสม: keep[i] = 255 → พิกเซลเดิม, 0 → พิกเซล AI */
export function blendKeep(orig: Buffer, ai: Buffer, keep: Uint8Array | Buffer, pixels: number): Buffer {
  const out = Buffer.alloc(pixels * 3);
  for (let i = 0; i < pixels; i++) {
    const k = keep[i]! / 255;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(orig[i * 3 + c]! * k + ai[i * 3 + c]! * (1 - k));
  }
  return out;
}

/** น้ำหนักคงเดิมทั้งภาพจากฟังก์ชันรายแถว */
export function rowKeepMask(width: number, height: number, weightOfRow: (y: number) => number): Uint8Array {
  const m = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) m.fill(weightOfRow(y), y * width, (y + 1) * width);
  return m;
}

/**
 * ลงสี: ความสว่าง (Y) จากภาพเดิมทุกพิกเซล + สี (Cb, Cr) จากผล AI (BT.601)
 * → รายละเอียด รูปทรง และใบหน้าเป็นของเดิมทั้งหมด AI เติมได้แค่สี
 */
export function mergeLumaChroma(orig: Buffer, ai: Buffer, pixels: number): Buffer {
  const out = Buffer.alloc(pixels * 3);
  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
  for (let i = 0; i < pixels; i++) {
    const o = i * 3;
    const y = 0.299 * orig[o]! + 0.587 * orig[o + 1]! + 0.114 * orig[o + 2]!;
    const r = ai[o]!;
    const g = ai[o + 1]!;
    const b = ai[o + 2]!;
    const cb = -0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
    // ส่วนต่างของแต่ละช่องจากความสว่าง — ถ้าสีจัดจนช่องใดเกิน 0–255 ให้ลดความอิ่มสีลง (ความสว่างคงเดิมเสมอ)
    const d = [1.402 * cr, -0.344136 * cb - 0.714136 * cr, 1.772 * cb];
    let k = 1;
    for (const dc of d) {
      if (y + dc > 255) k = Math.min(k, (255 - y) / dc);
      else if (y + dc < 0) k = Math.min(k, -y / dc);
    }
    out[o] = clamp(y + k * d[0]!);
    out[o + 1] = clamp(y + k * d[1]!);
    out[o + 2] = clamp(y + k * d[2]!);
  }
  return out;
}

/** ภาพเป็นขาวดำ/ซีดจนแทบไม่มีสีหรือไม่ (ค่าเฉลี่ยความอิ่มสีต่ำ) */
export function isNearlyGrayscale(rgb: Buffer, pixels: number, threshold = 14): boolean {
  let sum = 0;
  let n = 0;
  const step = Math.max(1, Math.floor(pixels / 40000));
  for (let i = 0; i < pixels; i += step) {
    const r = rgb[i * 3]!;
    const g = rgb[i * 3 + 1]!;
    const b = rgb[i * 3 + 2]!;
    sum += Math.max(r, g, b) - Math.min(r, g, b);
    n++;
  }
  return n > 0 && sum / n < threshold;
}

/**
 * alpha จากผล AI ที่ฉากเป็นสีพื้นเรียบ: ใกล้สีพื้น = โปร่ง แล้วเบลอเล็กน้อยให้ขอบนุ่ม
 * alphaOf(r,g,b) ส่งมาจาก shared (keyAlpha) เพื่อให้ทดสอบตรรกะได้ที่เดียว
 */
export async function alphaFromKeyed(ai: Buffer, width: number, height: number, alphaOf: (r: number, g: number, b: number) => number): Promise<Buffer> {
  const n = width * height;
  const a = Buffer.alloc(n);
  for (let i = 0; i < n; i++) a[i] = alphaOf(ai[i * 3]!, ai[i * 3 + 1]!, ai[i * 3 + 2]!);
  const sigma = Math.max(0.6, Math.min(width, height) / 1200);
  return sharp(a, { raw: { width, height, channels: 1 } }).blur(sigma).extractChannel(0).raw().toBuffer();
}

/** สัดส่วนพิกเซลที่ทึบ (ใช้ตรวจว่า AI หาวัตถุเจอจริงหรือไม่) */
export function opaqueRatio(alpha: Buffer): number {
  let n = 0;
  for (let i = 0; i < alpha.length; i++) if (alpha[i]! >= 128) n++;
  return alpha.length ? n / alpha.length : 0;
}

/** RGB 3 ช่อง → PNG */
export function rgbToPng(rgb: Buffer, width: number, height: number): Promise<Buffer> {
  return sharp(rgb, { raw: { width, height, channels: 3 } }).png().toBuffer();
}
