import sharp from 'sharp';
import { removeBackgroundAi } from './matting';
import { upscaleAi, UPSCALE_MAX_TOTAL, type UpscaleAiOptions } from './superres';
import { eraseRegions } from './textregion';
import { removeDust, smoothSkin, whiteBalance } from './restore';

/**
 * การปรับแต่งภาพ (ทำในเครื่อง/เซิร์ฟเวอร์ ไม่ส่งภาพออกภายนอก)
 * ทุกฟังก์ชันทำงานกับพิกเซลต้นฉบับโดยตรง ไม่สร้างใบหน้า/รายละเอียดขึ้นใหม่ จึงใช้กับ "โหมดรักษาภาพบุคคลต้นฉบับ" ได้
 * ยกเว้น `upscaleAi` ที่ AI เติมรายละเอียดเพิ่ม (ควบคุมด้วยค่า strength ผสมกับ Lanczos)
 */

export type ImageOp =
  | { op: 'sharpen'; sigma?: number; amount?: number }
  | { op: 'denoise'; strength?: 1 | 2 | 3 }
  | { op: 'adjust'; brightness?: number; saturation?: number; contrast?: number; gamma?: number; hue?: number }
  | { op: 'autoLevels' }
  | { op: 'upscale'; factor: number }
  /** ขยายด้วย AI (Real-ESRGAN ในเครื่อง ×4 แล้ว Lanczos ต่อ) scale 1–16 (1 = ปรับชัดไม่ขยาย), strength 0–1 ผสมกับ Lanczos */
  | { op: 'upscaleAi'; scale: number; strength?: number; tune?: UpscaleAiOptions['tune'] }
  /** ลบพื้นที่ (เช่น ข้อความเดิม) โดยระบายจากพื้นรอบ ๆ — พิกัดพิกเซลของภาพ */
  | { op: 'eraseRegions'; rects: Array<{ x: number; y: number; width: number; height: number }> }
  | { op: 'removeBackgroundColor'; tolerance?: number; feather?: number }
  /** ตัดคนออกจากฉากด้วยโมเดล MODNet ในเครื่อง (ไม่สร้างพิกเซลใหม่) */
  | { op: 'removeBackgroundAi' }
  /** ลบฝุ่น/คราบเล็ก ๆ และรอยขีดบาง ๆ (แทนเฉพาะจุดด้วยค่ากลางรอบข้าง ไม่สร้างรายละเอียดใหม่) */
  | { op: 'removeDust'; strength?: 1 | 2 | 3; scratches?: boolean }
  /** แก้ภาพซีด/อมสี (gray-world) strength 0–1 */
  | { op: 'whiteBalance'; strength?: number }
  /** ปรับผิวเนียน (ฟิลเตอร์ในเครื่อง ไม่ใช้ AI) strength 0–1 */
  | { op: 'smoothSkin'; strength?: number }
  | { op: 'extendCanvas'; top: number; right: number; bottom: number; left: number; mode: 'mirror' | 'edge' | 'blur' | 'color'; color?: string };

export const MAX_OUTPUT_PIXELS = 400_000_000;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export async function applyOps(input: Buffer, ops: ImageOp[]): Promise<{ data: Buffer; width: number; height: number }> {
  // ทำ auto-orient ก่อนเสมอ แล้วเก็บเป็น PNG (lossless) ระหว่างขั้นตอน
  let buf: Buffer = await sharp(input, { limitInputPixels: false }).rotate().png().toBuffer();
  for (const op of ops) buf = await applyOne(buf, op);
  const m = await sharp(buf, { limitInputPixels: false }).metadata();
  return { data: buf, width: m.width ?? 0, height: m.height ?? 0 };
}

async function applyOne(buf: Buffer, op: ImageOp): Promise<Buffer> {
  const img = sharp(buf, { limitInputPixels: false });
  switch (op.op) {
    case 'sharpen': {
      const sigma = clamp(op.sigma ?? 1, 0.3, 5);
      const amount = clamp(op.amount ?? 1, 0.1, 4);
      return img.sharpen({ sigma, m1: amount * 0.5, m2: amount * 2 }).png().toBuffer();
    }
    case 'denoise': {
      const s = op.strength ?? 1;
      // median ลบจุดรบกวน แล้ว sharpen เล็กน้อยคืนขอบ
      return img.median(s === 1 ? 3 : s === 2 ? 5 : 7).sharpen({ sigma: 0.6 }).png().toBuffer();
    }
    case 'adjust': {
      const b = clamp(op.brightness ?? 1, 0.2, 3);
      const s = clamp(op.saturation ?? 1, 0, 3);
      const h = clamp(op.hue ?? 0, -180, 180);
      let p = img.modulate({ brightness: b, saturation: s, hue: h });
      const c = clamp(op.contrast ?? 1, 0.2, 3);
      if (c !== 1) p = p.linear(c, 128 * (1 - c));
      const g = op.gamma ?? 1;
      if (g !== 1) p = p.gamma(clamp(g, 1, 3));
      return p.png().toBuffer();
    }
    case 'autoLevels':
      return img.normalise({ lower: 1, upper: 99 }).png().toBuffer();
    case 'upscale': {
      const f = clamp(op.factor, 1, 8);
      const m = await img.metadata();
      const w = Math.round((m.width ?? 0) * f);
      const h = Math.round((m.height ?? 0) * f);
      if (w * h > MAX_OUTPUT_PIXELS) throw new Error(`ภาพใหญ่เกินไป (${w}×${h})`);
      // Lanczos3 + unsharp mask: ขยายแบบคณิตศาสตร์ ไม่เติมรายละเอียดปลอม
      return img
        .resize(w, h, { kernel: 'lanczos3' })
        .sharpen({ sigma: 0.5 + f * 0.25, m1: 0.5, m2: 1.5 })
        .png()
        .toBuffer();
    }
    case 'upscaleAi': {
      const m = await img.metadata();
      const s = clamp(op.scale, 1, UPSCALE_MAX_TOTAL);
      if ((m.width ?? 0) * s * (m.height ?? 0) * s > MAX_OUTPUT_PIXELS) throw new Error('ขนาดหลังขยายใหญ่เกินไป');
      return upscaleAi(buf, { scale: s, strength: op.strength, tune: op.tune });
    }
    case 'eraseRegions':
      return eraseRegions(buf, op.rects.slice(0, 200));
    case 'removeBackgroundAi':
      return removeBackgroundAi(buf);
    case 'removeDust':
      return (await removeDust(buf, { strength: op.strength, scratches: op.scratches })).data;
    case 'whiteBalance':
      return whiteBalance(buf, op.strength ?? 1);
    case 'smoothSkin':
      return smoothSkin(buf, op.strength ?? 0.6);
    case 'removeBackgroundColor':
      return removeBackgroundByEdgeFlood(buf, op.tolerance ?? 32, op.feather ?? 1.2);
    case 'extendCanvas': {
      const ext = {
        top: Math.max(0, Math.round(op.top)),
        right: Math.max(0, Math.round(op.right)),
        bottom: Math.max(0, Math.round(op.bottom)),
        left: Math.max(0, Math.round(op.left)),
      };
      const m = await img.metadata();
      const W = (m.width ?? 0) + ext.left + ext.right;
      const H = (m.height ?? 0) + ext.top + ext.bottom;
      if (W * H > MAX_OUTPUT_PIXELS) throw new Error('ขนาดหลังขยายใหญ่เกินไป');
      if (op.mode === 'mirror') return img.extend({ ...ext, extendWith: 'mirror' }).png().toBuffer();
      if (op.mode === 'edge') return img.extend({ ...ext, extendWith: 'copy' }).png().toBuffer();
      if (op.mode === 'color') return img.extend({ ...ext, background: op.color ?? '#ffffff' }).png().toBuffer();
      // blur: ใช้ภาพเดิมขยายเต็มพื้นที่ + เบลอ เป็นฉากหลัง แล้ววางภาพเดิมไว้ตรงกลาง
      const bg = await sharp(buf, { limitInputPixels: false })
        .resize(W, H, { fit: 'cover' })
        .blur(Math.max(8, Math.min(W, H) / 40))
        .modulate({ brightness: 0.95 })
        .png()
        .toBuffer();
      return sharp(bg, { limitInputPixels: false }).composite([{ input: buf, left: ext.left, top: ext.top }]).png().toBuffer();
    }
  }
}

/**
 * ลบพื้นหลังสีเรียบ (ฉากถ่ายรูป ผนังสีเดียว) โดยเติมจากขอบภาพเข้าไป
 * - เก็บพิกเซลของบุคคล/วัตถุตามต้นฉบับทุกจุด (แก้แค่ช่อง alpha)
 * - เหมาะกับพื้นหลังสีเดียว ไม่เหมาะกับฉากหลังซับซ้อน
 */
export async function removeBackgroundByEdgeFlood(input: Buffer, tolerance = 32, feather = 1.2): Promise<Buffer> {
  const { data, info } = await sharp(input, { limitInputPixels: false })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const ch = 4;
  const tol2 = tolerance * tolerance * 3;
  const visited = new Uint8Array(W * H);
  const mask = new Uint8Array(W * H).fill(255);
  const stack = new Int32Array(W * H);
  let sp = 0;

  // สีอ้างอิง = ค่าเฉลี่ยของขอบภาพ
  let r = 0, g = 0, b = 0, n = 0;
  const sample = (i: number) => {
    r += data[i * ch]!;
    g += data[i * ch + 1]!;
    b += data[i * ch + 2]!;
    n++;
  };
  for (let x = 0; x < W; x++) { sample(x); sample((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { sample(y * W); sample(y * W + W - 1); }
  const ref = [r / n, g / n, b / n];

  const close = (i: number) => {
    const dr = data[i * ch]! - ref[0]!;
    const dg = data[i * ch + 1]! - ref[1]!;
    const db = data[i * ch + 2]! - ref[2]!;
    return dr * dr + dg * dg + db * db <= tol2;
  };
  const push = (i: number) => {
    if (!visited[i] && close(i)) {
      visited[i] = 1;
      stack[sp++] = i;
    }
  };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (sp > 0) {
    const i = stack[--sp]!;
    mask[i] = 0;
    const x = i % W;
    const y = (i - x) / W;
    if (x > 0) push(i - 1);
    if (x < W - 1) push(i + 1);
    if (y > 0) push(i - W);
    if (y < H - 1) push(i + W);
  }

  // ทำขอบนุ่ม (feather) ด้วยการเบลอ mask
  let alpha: Buffer = Buffer.from(mask);
  if (feather > 0) {
    // sharp ขยาย mask 1 แชนเนลเป็น 3 แชนเนลหลัง blur จึงต้องดึงกลับเป็นแชนเนลเดียว
    alpha = await sharp(alpha, { raw: { width: W, height: H, channels: 1 } })
      .blur(Math.max(0.3, feather))
      .extractChannel(0)
      .raw()
      .toBuffer();
  }
  if (alpha.length !== W * H) throw new Error(`mask size mismatch: ${alpha.length} != ${W * H}`);
  for (let i = 0; i < W * H; i++) {
    data[i * ch + 3] = Math.min(data[i * ch + 3]!, alpha[i]!);
  }
  return sharp(data, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
}
