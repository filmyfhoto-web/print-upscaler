import sharp from 'sharp';

/**
 * ซ่อมภาพเก่าแบบไม่ใช้ AI สร้างภาพ (ทำงานกับพิกเซลเดิม ไม่สร้างใบหน้าใหม่)
 * - removeDust: หาจุดฝุ่น/คราบเล็ก ๆ และรอยขีดบาง ๆ ที่ต่างจากค่ากลางรอบข้างมาก แล้วแทนเฉพาะจุดนั้นด้วยค่ากลาง (median)
 * - whiteBalance: แก้ภาพซีด/อมเหลือง-อมแดงด้วยสมมติฐาน gray-world บนช่วงโทนกลาง
 */

export interface DustOptions {
  /** 1 = เบา (เฉพาะจุดเด่นชัด), 2 = กลาง, 3 = แรง */
  strength?: 1 | 2 | 3;
  /** รวมรอยขีดบาง ๆ (ยาวได้) */
  scratches?: boolean;
}

export interface DustResult {
  data: Buffer;
  /** จำนวนพิกเซลที่ถูกแทน */
  fixedPixels: number;
  /** จำนวนจุด/รอยที่พบ */
  defects: number;
}

/**
 * ratio: จุดต้องเด่นกว่าความละเอียดของพื้นที่รอบ ๆ อย่างน้อยกี่เท่า
 * — ฝุ่นบนผิว/ฉากเรียบผ่านง่าย แต่จุดสว่างในตา หางตา รูจมูก ซึ่งรอบ ๆ มีรายละเอียดมาก จะไม่ถูกแตะ
 */
const PARAMS = {
  1: { win: 5, thr: 48, maxArea: 12, ratio: 6 },
  2: { win: 5, thr: 34, maxArea: 24, ratio: 4.5 },
  3: { win: 7, thr: 24, maxArea: 48, ratio: 3.5 },
} as const;

export async function removeDust(input: Buffer, opt: DustOptions = {}): Promise<DustResult> {
  const p = PARAMS[opt.strength ?? 2];
  const src = sharp(input, { limitInputPixels: false }).ensureAlpha();
  const { data, info } = await src.clone().raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  // ค่ากลางรอบข้าง (median ของ libvips เร็วมาก)
  const med = await sharp(data, { raw: { width: W, height: H, channels: 4 } }).median(p.win).raw().toBuffer();
  // ค่ากลางหน้าต่างกว้าง: ใช้เติมแทน และวัดขอบสีที่ JPEG กระจายออกไป (หน้าต่างแคบยังมีสีของรอยปนอยู่)
  const big = await sharp(data, { raw: { width: W, height: H, channels: 4 } }).median(p.win + 6).raw().toBuffer();
  const N = W * H;
  const lum = (b: Buffer, i: number) => 0.299 * b[i * 4]! + 0.587 * b[i * 4 + 1]! + 0.114 * b[i * 4 + 2]!;
  // แผนที่จุดที่ต่างจากค่ากลางมาก (ทั้งสว่างกว่า = ฝุ่นขาว และมืดกว่า = คราบ/ขีดดำ)
  const cand = new Uint8Array(N);
  const diff = new Float32Array(N);
  const dlum = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (data[i * 4 + 3]! < 16) continue;
    const dl = Math.abs(lum(data, i) - lum(med, i));
    dlum[i] = dl;
    if (dl > p.thr) cand[i] = 1;
    // ค่าต่างรวมสี (ใช้ขยายขอบ): JPEG กระจายสีของรอยออกไปไกลกว่าความสว่าง
    diff[i] = Math.max(Math.abs(data[i * 4]! - big[i * 4]!), Math.abs(data[i * 4 + 1]! - big[i * 4 + 1]!), Math.abs(data[i * 4 + 2]! - big[i * 4 + 2]!));
  }
  // เลือกเฉพาะกลุ่มเล็ก (ฝุ่น) หรือกลุ่มบางยาว (รอยขีด) — ขอบวัตถุจริงเป็นกลุ่มใหญ่และหนา จะไม่ถูกแตะ
  const fix = new Uint8Array(N);
  const seen = new Uint8Array(N);
  const comp: number[] = [];
  let defects = 0;
  for (let s = 0; s < N; s++) {
    if (!cand[s] || seen[s]) continue;
    comp.length = 0;
    seen[s] = 1;
    comp.push(s);
    let x0 = W;
    let y0 = H;
    let x1 = 0;
    let y1 = 0;
    for (let k = 0; k < comp.length; k++) {
      const i = comp[k]!;
      const x = i % W;
      const y = (i - x) / W;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (cand[j] && !seen[j]) {
            seen[j] = 1;
            comp.push(j);
          }
        }
    }
    const area = comp.length;
    const span = Math.max(x1 - x0 + 1, y1 - y0 + 1);
    // ความเด่นของจุด เทียบกับรายละเอียดของพื้นที่รอบ ๆ (ค่าต่างจากค่ากลางของจุดรอบวงห่าง 3 px)
    let peak = 0;
    let texSum = 0;
    let texN = 0;
    const stride = comp.length > 4000 ? Math.ceil(comp.length / 4000) : 1;
    for (let k = 0; k < comp.length; k++) {
      const i = comp[k]!;
      if (dlum[i]! > peak) peak = dlum[i]!;
      if (k % stride) continue;
      const x = i % W;
      const y = (i - x) / W;
      for (let dy = -3; dy <= 3; dy += 3)
        for (let dx = -3; dx <= 3; dx += 3) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (cand[j]) continue;
          texSum += Math.abs(lum(data, j) - lum(big, j));
          texN++;
        }
    }
    const tex = texN ? texSum / texN : 0;
    if (peak < p.ratio * Math.max(2, tex)) continue;
    const small = area <= p.maxArea;
    // รอยขีด: ยาวอย่างน้อย 3 เท่าของหน้าต่าง และหนาเฉลี่ยไม่เกิน ~2 พิกเซล
    const thin = !!opt.scratches && span >= p.win * 3 && area <= span * 2.2 && area <= 20000;
    if (small || thin) {
      defects++;
      for (const i of comp) fix[i] = 1;
    }
  }
  // ขอบนุ่มรอบฝุ่น/รอยขีด (เบลอจาก JPEG/สแกน): ขยายเข้าไปในพิกเซลข้างเคียงที่ยังต่างจากค่ากลางพอสมควร (สูงสุด 4 ชั้น)
  const low = Math.max(8, p.thr * 0.3);
  for (let pass = 0; pass < 4; pass++) {
    const add: number[] = [];
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (fix[i] || diff[i]! <= low) continue;
        if (fix[i - 1] || fix[i + 1] || fix[i - W] || fix[i + W] || fix[i - W - 1] || fix[i - W + 1] || fix[i + W - 1] || fix[i + W + 1]) add.push(i);
      }
    if (!add.length) break;
    for (const i of add) fix[i] = 1;
  }
  // ขยายจุดที่จะซ่อม 1 พิกเซล (ครอบขอบนุ่มของฝุ่น)
  const grow = fix.slice();
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!fix[y * W + x]) continue;
      if (x > 0) grow[y * W + x - 1] = 1;
      if (x < W - 1) grow[y * W + x + 1] = 1;
      if (y > 0) grow[(y - 1) * W + x] = 1;
      if (y < H - 1) grow[(y + 1) * W + x] = 1;
    }
  const out = Buffer.from(data);
  let fixed = 0;
  for (let i = 0; i < N; i++) {
    if (!grow[i]) continue;
    out[i * 4] = big[i * 4]!;
    out[i * 4 + 1] = big[i * 4 + 1]!;
    out[i * 4 + 2] = big[i * 4 + 2]!;
    fixed++;
  }
  const hasAlpha = (await sharp(input, { limitInputPixels: false }).metadata()).hasAlpha;
  let img = sharp(out, { raw: { width: W, height: H, channels: 4 } });
  if (!hasAlpha) img = img.removeAlpha();
  return { data: await img.png().toBuffer(), fixedPixels: fixed, defects };
}

/** แก้สีซีด/อมสี: ปรับให้ค่าเฉลี่ยของโทนกลางเป็นสีเทา (strength 0–1 ผสมกับต้นฉบับ) */
export async function whiteBalance(input: Buffer, strength = 1): Promise<Buffer> {
  const s = Math.max(0, Math.min(1, strength));
  const { data, info } = await sharp(input, { limitInputPixels: false }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const N = info.width * info.height;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < N; i++) {
    if (data[i * 4 + 3]! < 128) continue;
    const R = data[i * 4]!;
    const G = data[i * 4 + 1]!;
    const B = data[i * 4 + 2]!;
    const L = (R + G + B) / 3;
    // ข้ามไฮไลต์/เงาจัด (ไม่สะท้อนสีของแสง)
    if (L < 24 || L > 232) continue;
    r += R;
    g += G;
    b += B;
    n++;
  }
  if (n < 16) return sharp(input, { limitInputPixels: false }).png().toBuffer();
  r /= n;
  g /= n;
  b /= n;
  const avg = (r + g + b) / 3;
  // จำกัดการแก้ไม่ให้เกิน ±35% ต่อช่อง (กันภาพที่ตั้งใจให้เป็นโทนสีเดียว)
  const k = (c: number) => 1 + (Math.max(0.65, Math.min(1.35, avg / Math.max(1, c))) - 1) * s;
  const kr = k(r);
  const kg = k(g);
  const kb = k(b);
  const hasAlpha = (await sharp(input, { limitInputPixels: false }).metadata()).hasAlpha;
  let img = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).linear([kr, kg, kb, 1], [0, 0, 0, 0]);
  if (!hasAlpha) img = img.removeAlpha();
  return img.png().toBuffer();
}

/** พิกเซลนี้เป็นโทนผิวหรือไม่ (YCbCr แบบกว้าง ใช้ได้กับผิวเอเชีย) */
export function isSkinTone(r: number, g: number, b: number): boolean {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return y > 45 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173;
}

/**
 * ปรับผิวเนียน (ฟิลเตอร์ในเครื่อง ไม่ใช้ AI ไม่สร้างใบหน้าใหม่)
 * เบลอเฉพาะบริเวณโทนผิว แล้วผสมกลับไม่เกิน 75% ให้ยังเห็นเนื้อผิวจริง — ตา คิ้ว ปาก ผม (ไม่ใช่โทนผิว) แทบไม่ถูกแตะ
 */
export async function smoothSkin(input: Buffer, strength = 0.6): Promise<Buffer> {
  const { data, info } = await sharp(input, { limitInputPixels: false }).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const n = width * height;
  const rgb = Buffer.alloc(n * 3);
  const mask = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 4]!;
    const g = data[i * 4 + 1]!;
    const b = data[i * 4 + 2]!;
    rgb[i * 3] = r;
    rgb[i * 3 + 1] = g;
    rgb[i * 3 + 2] = b;
    mask[i] = data[i * 4 + 3]! > 8 && isSkinTone(r, g, b) ? 255 : 0;
  }
  const sigma = Math.max(1.5, Math.min(width, height) / 260);
  const [blur, soft] = await Promise.all([
    sharp(rgb, { raw: { width, height, channels: 3 } }).blur(sigma).raw().toBuffer(),
    sharp(mask, { raw: { width, height, channels: 1 } }).blur(Math.max(1, sigma * 1.5)).extractChannel(0).raw().toBuffer(),
  ]);
  const k = Math.max(0, Math.min(1, strength)) * 0.75;
  const out = Buffer.from(data);
  for (let i = 0; i < n; i++) {
    const w = (soft[i]! / 255) * k;
    if (w <= 0.002) continue;
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(rgb[i * 3 + c]! * (1 - w) + blur[i * 3 + c]! * w);
  }
  return sharp(out, { raw: { width, height, channels: 4 } }).png().toBuffer();
}
