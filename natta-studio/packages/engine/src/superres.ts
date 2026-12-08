/**
 * ขยายภาพด้วย AI (super-resolution) — Real-ESRGAN General x4v3 (BSD-3-Clause) รันในเครื่องด้วย onnxruntime
 *
 * - ไม่ส่งภาพลูกค้าออกไปภายนอก ไม่มีค่าใช้จ่ายต่อภาพ ไม่ต้องมี API Key
 * - **AI เติมรายละเอียดที่ไม่มีในภาพเดิม** (ขอบคม เส้นผม ลายผ้า) จึงอาจทำให้ผิว/ดวงตาดูต่างจากเดิมเล็กน้อย
 *   → มีค่า "ความแรง" ผสมกับการขยายแบบคำนวณ (Lanczos) ที่ไม่เติมรายละเอียด; 0 = Lanczos ล้วน, 1 = AI ล้วน
 * - โมเดลรับภาพครั้งละ 128×128 px (ขยาย ×4) จึงแบ่งภาพเป็นชิ้นที่มีขอบซ้อนกัน 10 px แล้วใช้เฉพาะส่วนกลางของแต่ละชิ้น ไม่มีรอยต่อ
 * - ไฟล์โมเดล (~4.5 MB) ดาวน์โหลดจาก Qualcomm AI Hub (ตรึงเวอร์ชัน v0.68.0) และตรวจ SHA-256 ทุกไฟล์
 */
import sharp from 'sharp';
import { ensureModel, modelPath, serialQueue, sessionLoader, type ModelSpec } from './models';
import { applyColourCoeffs, colourGuidedCoeffs, flatPalette, smoothChroma, snapGraphicEdges } from './fidelity';

export const ESRGAN_MODEL: ModelSpec = {
  id: 'realesrgan-general-x4v3',
  name: 'Real-ESRGAN General x4v3 (BSD-3-Clause, Qualcomm AI Hub v0.68.0)',
  url: 'https://qaihub-public-assets.s3.us-west-2.amazonaws.com/qai-hub-models/models/real_esrgan_general_x4v3/releases/v0.68.0/real_esrgan_general_x4v3-onnx-float.zip',
  sha256: 'b9201fd659b77335fcd746bde63d30a989c86a6f479744127a7678df806682c5',
  bytes: 4_541_756,
  subdir: true,
  zipFiles: [
    { name: 'real_esrgan_general_x4v3.onnx', sha256: '604aa55f73e84ffc2e423289c5e3973478476a67c8bf0b6ac85d8ed1958dd35e', bytes: 165_681 },
    { name: 'real_esrgan_general_x4v3.data', sha256: '512d0ec9940c2e9d85d27f2952f12a0b77b7841dc22df4ce9f3ea458bc98f37f', bytes: 4_836_096 },
  ],
};

/** ขนาดชิ้นที่โมเดลรับ / อัตราขยายของโมเดล / ขอบที่ซ้อนกันระหว่างชิ้น */
export const SR_TILE = 128;
export const SR_SCALE = 4;
export const SR_PAD = 10;

export function upscaleModelPath() {
  return modelPath(ESRGAN_MODEL);
}

export function ensureUpscaleModel(): Promise<string> {
  return ensureModel(ESRGAN_MODEL);
}

/** จำกัดขนาดภาพต้นฉบับ (ล้านพิกเซล) — ภาพ ×4 ระหว่างประมวลผลใช้หน่วยความจำ 48 MB ต่อ 1 ล้านพิกเซลต้นฉบับ */
export function maxUpscaleInputMp() {
  const v = Number(process.env.NATTA_AI_UPSCALE_MAX_MP);
  return Number.isFinite(v) && v > 0 ? v : 4;
}

export interface SrTile {
  /** ตำแหน่งชิ้นที่ส่งเข้าโมเดล (มุมซ้ายบน) — ชิ้นอาจเลยขอบภาพถ้าภาพเล็กกว่า 128 px */
  tx: number;
  ty: number;
  /** ส่วนกลางของชิ้นที่นำไปใช้ [x0, x1) × [y0, y1) ในพิกัดภาพต้นฉบับ */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

function axis(n: number): { t: number; c0: number; c1: number }[] {
  const core = SR_TILE - 2 * SR_PAD;
  const out: { t: number; c0: number; c1: number }[] = [];
  for (let c0 = 0; c0 < n; c0 += core) {
    const c1 = Math.min(n, c0 + core);
    const t = n <= SR_TILE ? 0 : Math.min(Math.max(0, c0 - SR_PAD), n - SR_TILE);
    out.push({ t, c0, c1 });
  }
  return out;
}

/** แบ่งภาพเป็นชิ้น: ส่วนกลางของทุกชิ้นรวมกันครอบคลุมทุกพิกเซลพอดีครั้งเดียว และมีบริบทรอบ ๆ อย่างน้อย SR_PAD px (ยกเว้นขอบภาพ) */
export function srTiles(width: number, height: number): SrTile[] {
  const tiles: SrTile[] = [];
  for (const y of axis(height)) for (const x of axis(width)) tiles.push({ tx: x.t, ty: y.t, x0: x.c0, x1: x.c1, y0: y.c0, y1: y.c1 });
  return tiles;
}

const getSession = sessionLoader(ESRGAN_MODEL);
const queue = serialQueue();

/** ขยาย RGB ×4 ด้วยโมเดล (ภาพ raw 3 ช่อง) */
async function srX4(rgb: Buffer, W: number, H: number): Promise<Buffer> {
  const { ort, sess } = await getSession();
  const T = SR_TILE;
  const S = SR_SCALE;
  const N = T * S;
  const OW = W * S;
  const out = Buffer.alloc(OW * H * S * 3);
  const inp = new Float32Array(3 * T * T);
  const inputName = sess.inputNames[0]!;
  const outputName = sess.outputNames[0]!;
  for (const t of srTiles(W, H)) {
    for (let y = 0; y < T; y++) {
      const sy = Math.min(H - 1, t.ty + y);
      for (let x = 0; x < T; x++) {
        const si = (sy * W + Math.min(W - 1, t.tx + x)) * 3;
        const di = y * T + x;
        inp[di] = rgb[si]! / 255;
        inp[T * T + di] = rgb[si + 1]! / 255;
        inp[2 * T * T + di] = rgb[si + 2]! / 255;
      }
    }
    const r = await sess.run({ [inputName]: new ort.Tensor('float32', inp, [1, 3, T, T]) });
    const o = r[outputName]!.data as Float32Array;
    for (let oy = t.y0 * S; oy < t.y1 * S; oy++) {
      const ly = oy - t.ty * S;
      for (let ox = t.x0 * S; ox < t.x1 * S; ox++) {
        const li = ly * N + (ox - t.tx * S);
        const di = (oy * OW + ox) * 3;
        out[di] = Math.max(0, Math.min(255, Math.round(o[li]! * 255)));
        out[di + 1] = Math.max(0, Math.min(255, Math.round(o[N * N + li]! * 255)));
        out[di + 2] = Math.max(0, Math.min(255, Math.round(o[2 * N * N + li]! * 255)));
      }
    }
  }
  return out;
}

/** อัตราขยายสูงสุดรวม: AI ขยาย ×4 แล้วขยายต่อแบบ Lanczos (สำหรับงานป้ายขนาดใหญ่) */
export const UPSCALE_MAX_TOTAL = 16;

/** จำกัดขนาดภาพผลลัพธ์ (ล้านพิกเซล) — กันหน่วยความจำเต็มบนเซิร์ฟเวอร์ (ปรับด้วย NATTA_AI_UPSCALE_MAX_OUTPUT_MP) */
export function maxUpscaleOutputMp() {
  const v = Number(process.env.NATTA_AI_UPSCALE_MAX_OUTPUT_MP);
  return Number.isFinite(v) && v > 0 ? v : 100;
}

export interface UpscaleAiOptions {
  /**
   * อัตราขยาย 1–16: โมเดลขยาย ×4 เสมอ แล้วย่อ/ขยายต่อด้วย Lanczos ให้ได้ขนาดที่ต้องการ
   * scale = 1 คือ "ปรับชัดโดยไม่เปลี่ยนขนาด" (ลบรอยแตก JPEG/ขอบเบลอ แล้วย่อกลับขนาดเดิม)
   */
  scale: number;
  /** ความแรง AI 0–1: ผสมกับผลขยายแบบ Lanczos (ค่าเริ่มต้น 1) */
  strength?: number;
  /** ตัวเลือกเก็บรายละเอียด (ดู UpscaleTune ใน @natta/shared) — ไม่ใส่ = ทำงานแบบเดิม */
  tune?: {
    colour?: boolean;
    graphic?: boolean;
    jpeg?: boolean;
    descreen?: boolean;
    deblur?: boolean;
    print?: boolean;
  };
}

/** ขนาดสูงสุด (พิกเซล) ที่ใช้หาสมการปรับสี — สัมประสิทธิ์เรียบอยู่แล้ว จึงคำนวณที่ความละเอียดต่ำได้ ประหยัดหน่วยความจำ */
const COLOUR_FIT_MAX_PX = 500_000;

/** ขยายภาพด้วย AI คืนเป็น PNG (คงช่องโปร่งใสไว้ — alpha ขยายแบบ Lanczos) */
export function upscaleAi(input: Buffer, opts: UpscaleAiOptions): Promise<Buffer> {
  return queue(async () => {
    const scale = Math.min(UPSCALE_MAX_TOTAL, Math.max(1, opts.scale));
    const k = Math.min(1, Math.max(0, opts.strength ?? 1));
    const meta = await sharp(input, { limitInputPixels: false }).metadata();
    const W = meta.width ?? 0;
    const H = meta.height ?? 0;
    const maxMp = maxUpscaleInputMp();
    if (W * H > maxMp * 1e6) {
      throw new Error(`ภาพใหญ่เกินไปสำหรับขยายด้วย AI (${W}×${H} px — สูงสุด ${maxMp} ล้านพิกเซล) ภาพขนาดนี้มักละเอียดพอแล้ว ใช้การขยายแบบคำนวณ หรือครอปก่อน`);
    }
    const w = Math.round(W * scale);
    const h = Math.round(H * scale);
    const maxOut = maxUpscaleOutputMp();
    if (w * h > maxOut * 1e6) {
      throw new Error(`ภาพหลังขยายใหญ่เกินไป (${w}×${h} px = ${Math.round((w * h) / 1e6)} ล้านพิกเซล — สูงสุด ${maxOut}) ลด DPI หรืออัตราขยาย (ป้ายที่ดูจากระยะไกลใช้ DPI ต่ำได้)`);
    }
    const tune = opts.tune ?? {};
    let { data: rgb } = await sharp(input, { limitInputPixels: false }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
    // ก่อนขยาย: ล้างเม็ดสกรีน (เบลอเล็กน้อย) · ล้างสีเลอะจาก JPEG (เบลอเฉพาะสี)
    if (tune.descreen) rgb = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).blur(1).raw().toBuffer();
    if (tune.jpeg) smoothChroma(rgb, W, H);
    const W4 = W * SR_SCALE;
    const H4 = H * SR_SCALE;
    let src: ReturnType<typeof sharp>;
    if (k <= 0 && !tune.graphic) {
      src = sharp(rgb, { raw: { width: W, height: H, channels: 3 } });
    } else if (k <= 0) {
      // ไม่ใช้ AI แต่ต้องการขอบคมแบบกราฟิก → ขยาย Lanczos ×4 แล้วทำขอบ
      const x4 = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).resize(W4, H4, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer();
      snapGraphicEdges(x4, W4, H4, flatPalette(rgb, W, H), rgb, W, H);
      src = sharp(x4, { raw: { width: W4, height: H4, channels: 3 }, limitInputPixels: false });
    } else {
      // ผสมกับ Lanczos ที่ความละเอียด ×4 (เขียนทับในบัฟเฟอร์เดิม ประหยัดหน่วยความจำ) แล้วย่อ/ขยายครั้งเดียวไปขนาดสุดท้าย
      const x4 = await srX4(rgb, W, H);
      if (k < 1) {
        const base = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).resize(W4, H4, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer();
        for (let i = 0; i < x4.length; i++) x4[i] = Math.round(base[i]! * (1 - k) + x4[i]! * k);
      }
      if (tune.colour || tune.graphic) {
        // คงสีเดิม: หาสมการสีทีละบริเวณให้ผล AI (ย่อลง) ตรงกับภาพต้นฉบับ แล้วใช้กับภาพ ×4
        const f = Math.min(1, Math.sqrt(COLOUR_FIT_MAX_PX / (W * H)));
        const fw = Math.max(2, Math.round(W * f));
        const fh = Math.max(2, Math.round(H * f));
        const target = f < 1 ? await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).resize(fw, fh, { fit: 'fill', kernel: 'cubic' }).raw().toBuffer() : rgb;
        const guide = await sharp(x4, { raw: { width: W4, height: H4, channels: 3 }, limitInputPixels: false }).resize(fw, fh, { fit: 'fill', kernel: 'cubic' }).raw().toBuffer();
        applyColourCoeffs(x4, W4, H4, colourGuidedCoeffs(guide, target, fw, fh), fw, fh);
      }
      if (tune.graphic) snapGraphicEdges(x4, W4, H4, flatPalette(rgb, W, H), rgb, W, H);
      src = sharp(x4, { raw: { width: W4, height: H4, channels: 3 }, limitInputPixels: false });
    }
    let outImg = src.resize(w, h, { fit: 'fill', kernel: 'lanczos3' });
    // หลังปรับสี ขอบนุ่มลงเล็กน้อย → เพิ่มความคมเฉพาะความสว่าง (sharp ทำบนช่อง L ไม่เปลี่ยนสี) · โหมดกราฟิกคมจากการทำขอบแล้ว ไม่ต้อง (กันขอบเป็นวง)
    if (k > 0 && tune.colour && !tune.graphic && !tune.deblur) outImg = outImg.sharpen({ sigma: 0.8, m1: 1, m2: 2 });
    if (tune.deblur) outImg = outImg.sharpen({ sigma: 1.2, m1: 1, m2: 3 });
    if (tune.print) outImg = outImg.modulate({ saturation: 1.12 }).linear(1.05, -6);
    if (meta.hasAlpha) {
      const alpha = await sharp(input, { limitInputPixels: false }).extractChannel('alpha').resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer();
      outImg = sharp(await outImg.raw().toBuffer(), { raw: { width: w, height: h, channels: 3 }, limitInputPixels: false }).joinChannel(alpha, { raw: { width: w, height: h, channels: 1 } });
    }
    return outImg.png().toBuffer();
  });
}
