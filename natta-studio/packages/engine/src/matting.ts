/**
 * ตัดคนออกจากฉากหลังด้วยโมเดล MODNet (portrait matting, Apache-2.0) รันในเครื่องด้วย onnxruntime
 *
 * - ไม่ส่งภาพลูกค้าออกไปภายนอก และไม่มีค่าใช้จ่ายต่อภาพ
 * - ไม่สร้างพิกเซลใหม่: ผลลัพธ์คือภาพเดิม + ช่องโปร่งใส (alpha) — พิกเซลทึบไม่ถูกแก้เลย
 *   มีเพียงพิกเซลขอบที่โปร่งแสง (เส้นผม) ที่แก้สีให้เป็นสีของตัวคนรอบ ๆ เพื่อไม่ให้มีขอบสีฉากเก่าเวลาวางบนฉากใหม่
 * - ไฟล์โมเดลดาวน์โหลดจาก Hugging Face ครั้งแรกที่ใช้ (หรือตอน build) แล้วตรวจ SHA-256 ก่อนใช้งานเสมอ
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';

export const MODNET_MODEL = {
  name: 'MODNet portrait matting (Xenova/modnet, Apache-2.0)',
  // ตรึง revision เพื่อให้ได้ไฟล์เดิมทุกครั้ง
  url: 'https://huggingface.co/Xenova/modnet/resolve/fa2fa546052fba4c08921230a26cc69a333fca12/onnx/model.onnx',
  sha256: '07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9',
  bytes: 25_888_640,
  fileName: 'modnet.onnx',
};

let modelDir = process.env.NATTA_MODEL_DIR || path.resolve(process.cwd(), 'models');

/** ตั้งโฟลเดอร์เก็บไฟล์โมเดล (เซิร์ฟเวอร์: env NATTA_MODEL_DIR, แอปเดสก์ท็อป: โฟลเดอร์ userData) */
export function setModelDir(dir: string) {
  modelDir = dir;
  session = null;
}

export function mattingModelPath() {
  return path.join(modelDir, MODNET_MODEL.fileName);
}

async function sha256File(p: string): Promise<string> {
  const h = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    fs.createReadStream(p).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve());
  });
  return h.digest('hex');
}

let downloading: Promise<string> | null = null;

/** ให้แน่ใจว่ามีไฟล์โมเดลที่ถูกต้อง (ดาวน์โหลด + ตรวจ SHA-256 ถ้ายังไม่มี) คืน path ของไฟล์ */
export function ensureMattingModel(): Promise<string> {
  const p = mattingModelPath();
  if (!downloading) {
    downloading = (async () => {
      if (fs.existsSync(p) && fs.statSync(p).size === MODNET_MODEL.bytes && (await sha256File(p)) === MODNET_MODEL.sha256) return p;
      fs.mkdirSync(path.dirname(p), { recursive: true });
      const res = await fetch(MODNET_MODEL.url, { redirect: 'follow' });
      if (!res.ok || !res.body) throw new Error(`ดาวน์โหลดโมเดลตัดฉากไม่สำเร็จ (HTTP ${res.status})`);
      const tmp = `${p}.${process.pid}.download`;
      const buf = Buffer.from(await res.arrayBuffer());
      const sum = crypto.createHash('sha256').update(buf).digest('hex');
      if (sum !== MODNET_MODEL.sha256) throw new Error('ไฟล์โมเดลตัดฉากที่ดาวน์โหลดไม่ตรงกับค่า SHA-256 ที่กำหนด — ไม่ใช้งานไฟล์นี้');
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, p);
      return p;
    })().catch((e) => {
      downloading = null;
      throw e;
    });
  }
  return downloading;
}

type OrtModule = typeof import('onnxruntime-node');
type Session = import('onnxruntime-node').InferenceSession;
let session: Promise<{ ort: OrtModule; sess: Session }> | null = null;

function getSession() {
  if (!session) {
    session = (async () => {
      const file = await ensureMattingModel();
      const ort = (await import('onnxruntime-node')) as OrtModule;
      const sess = await ort.InferenceSession.create(file, { graphOptimizationLevel: 'all' });
      return { ort, sess };
    })().catch((e) => {
      session = null;
      throw e;
    });
  }
  return session;
}

/** ขนาดภาพที่ส่งเข้าโมเดล: ด้านสั้น ~512 px และหาร 32 ลงตัว */
export function modnetInputSize(width: number, height: number, shortSide = 512): { width: number; height: number } {
  const s = shortSide / Math.min(width, height);
  return {
    width: Math.max(32, Math.round((width * s) / 32) * 32),
    height: Math.max(32, Math.round((height * s) / 32) * 32),
  };
}

/** คำนวณ alpha matte (0–255) ขนาดเท่าภาพต้นฉบับ */
export async function personMatte(rgb: Buffer, width: number, height: number): Promise<Buffer> {
  const { ort, sess } = await getSession();
  const inSize = modnetInputSize(width, height);
  const { data, info } = await sharp(rgb, { raw: { width, height, channels: 3 } })
    .resize(inSize.width, inSize.height, { fit: 'fill', kernel: 'cubic' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const n = inSize.width * inSize.height;
  const input = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) input[c * n + i] = (data[i * info.channels + c]! / 255 - 0.5) / 0.5;
  }
  const out = await sess.run({ [sess.inputNames[0]!]: new ort.Tensor('float32', input, [1, 3, inSize.height, inSize.width]) });
  const m = out[sess.outputNames[0]!]!.data as Float32Array;
  const small = Buffer.alloc(n);
  for (let i = 0; i < n; i++) small[i] = Math.max(0, Math.min(255, Math.round(m[i]! * 255)));
  return sharp(small, { raw: { width: inSize.width, height: inSize.height, channels: 1 } })
    .resize(width, height, { fit: 'fill', kernel: 'lanczos3' })
    .extractChannel(0)
    .raw()
    .toBuffer();
}

/** เบลอแบบถ่วงน้ำหนัก: คืนค่าเฉลี่ยสีของพิกเซลตัวอย่าง (weight > 0) รอบ ๆ แต่ละจุด และความหนาแน่นของตัวอย่าง (0–1) */
async function weightedBlur(rgb: Buffer, weight: Uint8Array, width: number, height: number, sigma: number) {
  const n = width * height;
  const colw = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    const w = weight[i]! / 255;
    for (let c = 0; c < 3; c++) colw[i * 3 + c] = Math.round(rgb[i * 3 + c]! * w);
  }
  // เบลอสีกับน้ำหนักแยกกัน (ภาพ 3 ช่อง/1 ช่อง ไม่มี alpha — sharp จะไม่ premultiply)
  const [bc, bw] = await Promise.all([
    sharp(colw, { raw: { width, height, channels: 3 } }).blur(sigma).raw().toBuffer(),
    sharp(Buffer.from(weight.buffer, weight.byteOffset, n), { raw: { width, height, channels: 1 } }).blur(sigma).extractChannel(0).raw().toBuffer(),
  ]);
  return { color: bc, density: bw };
}

/**
 * รวมภาพกับ alpha และแก้สีพิกเซลขอบที่โปร่งแสง (เส้นผม/ขอบเสื้อ) ไม่ให้มีสีฉากเดิมติดมา
 * วิธี: ประมาณ "สีของตัวคน" รอบ ๆ จากพิกเซลที่ทึบแน่นอน (α > 90%) แล้วผสมเข้ากับสีเดิมตามความโปร่ง
 *       ยิ่งโปร่งมาก (ปนฉากมาก) ยิ่งใช้สีตัวคนมาก — พิกเซลทึบ (α = 1) ไม่ถูกแก้เลย
 */
export async function composeCutout(rgb: Buffer, alpha: Buffer, width: number, height: number): Promise<Buffer> {
  const n = width * height;
  const fgWeight = new Uint8Array(n);
  for (let i = 0; i < n; i++) fgWeight[i] = alpha[i]! > 230 ? 255 : 0;
  const sigma = Math.max(4, Math.round(Math.min(width, height) / 60));
  const fg = await weightedBlur(rgb, fgWeight, width, height, sigma);
  const out = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    const a = alpha[i]! / 255;
    out[i * 4 + 3] = alpha[i]!;
    if (a >= 0.999 || a <= 0.002) {
      for (let c = 0; c < 3; c++) out[i * 4 + c] = rgb[i * 3 + c]!;
      continue;
    }
    const dens = fg.density[i]! / 255;
    const k = Math.min(1, dens / 0.08); // มีตัวอย่างสีตัวคนใกล้ ๆ พอหรือไม่
    const keep = a * a * a; // สัดส่วนสีเดิมที่เก็บไว้
    for (let c = 0; c < 3; c++) {
      const I = rgb[i * 3 + c]!;
      const F = dens > 0.001 ? fg.color[i * 3 + c]! / dens : I;
      const est = k * F + (1 - k) * I;
      out[i * 4 + c] = Math.max(0, Math.min(255, Math.round(keep * I + (1 - keep) * est)));
    }
  }
  return out;
}

/** ตัดคนออกจากฉาก คืนเป็น PNG โปร่งใสขนาดเท่าเดิม */
export async function removeBackgroundAi(input: Buffer): Promise<Buffer> {
  const { data: rgb, info } = await sharp(input, { limitInputPixels: false }).rotate().removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const alpha = await personMatte(rgb, width, height);
  const rgba = await composeCutout(rgb, alpha, width, height);
  return sharp(rgba, { raw: { width, height, channels: 4 } }).png().toBuffer();
}
