/**
 * เก็บรายละเอียดหลังขยายด้วย AI — ทำในเครื่อง ไม่มี AI สร้างภาพใหม่
 *
 * 1) คงสีเดิม (colour guided filter): ที่ความละเอียดต่ำ หาสมการเชิงเส้นทีละบริเวณ out_c = Σ a_ck·AI_k + b_c
 *    ให้ผล AI (ย่อลง) ตรงกับภาพต้นฉบับ แล้วนำสัมประสิทธิ์ (เรียบ) ไปใช้กับผล AI ความละเอียดเต็ม
 *    → สีกลับมาตรงต้นฉบับ แต่ยังคงขอบคมที่ AI สร้าง (He et al., Guided Image Filtering — แบบ 3 ช่องสี)
 * 2) ขอบคมแบบกราฟิก: หาชุดสีพื้นเรียบของภาพเดิม → ทุกพิกเซลที่อยู่ระหว่างสองสีในชุด (เช่นขอบตัวหนังสือ)
 *    ถูกบีบช่วงผสมให้แคบลง → ขอบคม สีพื้นตรงสีเดิม · บริเวณไล่สี/ภาพถ่ายไม่ถูกแตะ (ใช้หน้ากากขอบจากภาพเดิม)
 * 3) ก่อนขยาย: ล้างสีเลอะจาก JPEG (เบลอเฉพาะสี ไม่เบลอความสว่าง) · ล้างเม็ดสกรีน (เบลอเล็กน้อย)
 */

export function boxMean(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let s = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) s += src[row + x]!;
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w - 1, x + r);
      tmp[row + x] = s / (x1 - x0 + 1);
      if (x + r + 1 < w) s += src[row + x + r + 1]!;
      if (x - r >= 0) s -= src[row + x - r]!;
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++) s += tmp[y * w + x]!;
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(h - 1, y + r);
      out[y * w + x] = s / (y1 - y0 + 1);
      if (y + r + 1 < h) s += tmp[(y + r + 1) * w + x]!;
      if (y - r >= 0) s -= tmp[(y - r) * w + x]!;
    }
  }
  return out;
}

/**
 * สัมประสิทธิ์ colour guided filter ที่ความละเอียด w×h (guide = ผล AI ย่อลง, target = ภาพต้นฉบับ ขนาดเดียวกัน, RGB 8 บิต)
 * คืน 12 แผนที่: a[c][k] (9) แล้ว b[c] (3)
 */
export function colourGuidedCoeffs(guide: Uint8Array, target: Uint8Array, w: number, h: number, r = 3, eps = 1e-3): Float32Array[] {
  const n = w * h;
  const I = [0, 1, 2].map(() => new Float32Array(n));
  const P = [0, 1, 2].map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      I[c]![i] = guide[i * 3 + c]! / 255;
      P[c]![i] = target[i * 3 + c]! / 255;
    }
  }
  const mI = I.map((a) => boxMean(a, w, h, r));
  const mP = P.map((a) => boxMean(a, w, h, r));
  const prod = (a: Float32Array, b: Float32Array) => {
    const o = new Float32Array(n);
    for (let i = 0; i < n; i++) o[i] = a[i]! * b[i]!;
    return boxMean(o, w, h, r);
  };
  const pairs: [number, number][] = [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 1],
    [1, 2],
    [2, 2],
  ];
  const mII = pairs.map(([a, b]) => prod(I[a]!, I[b]!));
  const mIP = [0, 1, 2].map((c) => [0, 1, 2].map((k) => prod(I[k]!, P[c]!)));
  const A = Array.from({ length: 9 }, () => new Float32Array(n));
  const B = [0, 1, 2].map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    const m0 = mI[0]![i]!;
    const m1 = mI[1]![i]!;
    const m2 = mI[2]![i]!;
    const s00 = mII[0]![i]! - m0 * m0 + eps;
    const s01 = mII[1]![i]! - m0 * m1;
    const s02 = mII[2]![i]! - m0 * m2;
    const s11 = mII[3]![i]! - m1 * m1 + eps;
    const s12 = mII[4]![i]! - m1 * m2;
    const s22 = mII[5]![i]! - m2 * m2 + eps;
    // inverse of the symmetric 3×3 covariance (+eps·I)
    const c00 = s11 * s22 - s12 * s12;
    const c01 = s02 * s12 - s01 * s22;
    const c02 = s01 * s12 - s02 * s11;
    const c11 = s00 * s22 - s02 * s02;
    const c12 = s01 * s02 - s00 * s12;
    const c22 = s00 * s11 - s01 * s01;
    const det = s00 * c00 + s01 * c01 + s02 * c02;
    for (let c = 0; c < 3; c++) {
      const mp = mP[c]![i]!;
      const v0 = mIP[c]![0]![i]! - m0 * mp;
      const v1 = mIP[c]![1]![i]! - m1 * mp;
      const v2 = mIP[c]![2]![i]! - m2 * mp;
      const a0 = (c00 * v0 + c01 * v1 + c02 * v2) / det;
      const a1 = (c01 * v0 + c11 * v1 + c12 * v2) / det;
      const a2 = (c02 * v0 + c12 * v1 + c22 * v2) / det;
      A[c * 3]![i] = a0;
      A[c * 3 + 1]![i] = a1;
      A[c * 3 + 2]![i] = a2;
      B[c]![i] = mp - a0 * m0 - a1 * m1 - a2 * m2;
    }
  }
  return [...A, ...B].map((m) => boxMean(m, w, h, r));
}

/** ใช้สัมประสิทธิ์ (ขนาด w×h) กับภาพ RGB ขนาด W×H — ขยายสัมประสิทธิ์แบบ bilinear ทีละแถว และเขียนทับในบัฟเฟอร์เดิม */
export function applyColourCoeffs(img: Uint8Array, W: number, H: number, coef: Float32Array[], w: number, h: number): void {
  const sx = w / W;
  const sy = h / H;
  const rows = coef.map(() => new Float32Array(w));
  const x0s = new Int32Array(W);
  const txs = new Float32Array(W);
  for (let X = 0; X < W; X++) {
    const fx = Math.min(w - 1, Math.max(0, (X + 0.5) * sx - 0.5));
    const x0 = Math.max(0, Math.min(w - 2, Math.floor(fx)));
    x0s[X] = x0;
    txs[X] = w > 1 ? fx - x0 : 0;
  }
  for (let Y = 0; Y < H; Y++) {
    const fy = Math.min(h - 1, Math.max(0, (Y + 0.5) * sy - 0.5));
    const y0 = Math.max(0, Math.min(h - 2, Math.floor(fy)));
    const y1 = Math.min(h - 1, y0 + 1);
    const ty = h > 1 ? fy - y0 : 0;
    for (let m = 0; m < coef.length; m++) {
      const f = coef[m]!;
      const r = rows[m]!;
      for (let x = 0; x < w; x++) r[x] = f[y0 * w + x]! * (1 - ty) + f[y1 * w + x]! * ty;
    }
    for (let X = 0; X < W; X++) {
      const x0 = x0s[X]!;
      const x1 = Math.min(w - 1, x0 + 1);
      const tx = txs[X]!;
      const o = (Y * W + X) * 3;
      const i0 = img[o]! / 255;
      const i1 = img[o + 1]! / 255;
      const i2 = img[o + 2]! / 255;
      for (let c = 0; c < 3; c++) {
        const L = (a: Float32Array) => a[x0]! + (a[x1]! - a[x0]!) * tx;
        const v = L(rows[c * 3]!) * i0 + L(rows[c * 3 + 1]!) * i1 + L(rows[c * 3 + 2]!) * i2 + L(rows[9 + c]!);
        img[o + c] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
      }
    }
  }
}

const luma = (d: Uint8Array, i: number) => d[i]! * 0.299 + d[i + 1]! * 0.587 + d[i + 2]! * 0.114;

/**
 * ชุดสีพื้นเรียบ (สีหมึก) ของภาพกราฟิก: พิกเซลที่เพื่อนบ้านสีใกล้กัน + แกนกลางเส้นตัวหนังสือบาง (จุดสว่าง/มืดสุดเฉพาะที่)
 * → รวมสีที่ใกล้กัน (JPEG ทำให้สีเดียวกระจาย) → ตัดสีที่เป็นสีผสมระหว่างสองสีที่พบมากกว่า (ขอบ/ไล่สี)
 */
export function flatPalette(rgb: Uint8Array, w: number, h: number, maxColours = 16): number[][] {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  let counted = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 3;
      let mx = 0;
      for (const d of [-3, 3, -3 * w, 3 * w]) for (let c = 0; c < 3; c++) mx = Math.max(mx, Math.abs(rgb[i + c]! - rgb[i + d + c]!));
      if (mx > 22) {
        const l0 = luma(rgb, i);
        let lo = true;
        let hi = true;
        let cmax = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const l = luma(rgb, i + (dy * w + dx) * 3);
            if (l < l0) lo = false;
            if (l > l0) hi = false;
            cmax = Math.max(cmax, Math.abs(l - l0));
          }
        }
        if (!((lo || hi) && cmax > 40)) continue;
      }
      counted++;
      const k = ((rgb[i]! >> 4) << 8) | ((rgb[i + 1]! >> 4) << 4) | (rgb[i + 2]! >> 4);
      const e = bins.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
      e.n++;
      e.r += rgb[i]!;
      e.g += rgb[i + 1]!;
      e.b += rgb[i + 2]!;
      bins.set(k, e);
    }
  }
  const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
  const groups: { n: number; c: number[] }[] = [];
  for (const e of [...bins.values()].sort((a, b) => b.n - a.n)) {
    const c = [e.r / e.n, e.g / e.n, e.b / e.n];
    const g = groups.find((p) => dist(p.c, c) < 30);
    if (g) {
      const t = g.n + e.n;
      g.c = g.c.map((v, j) => (v * g.n + c[j]! * e.n) / t);
      g.n = t;
    } else groups.push({ n: e.n, c });
  }
  const pal = groups.filter((g) => g.n >= Math.max(30, counted * 0.002)).sort((a, b) => b.n - a.n).slice(0, maxColours * 2);
  const keep: number[][] = [];
  for (let i = 0; i < pal.length && keep.length < maxColours; i++) {
    const c = pal[i]!.c;
    let mixture = false;
    for (let a = 0; a < i && !mixture; a++) {
      for (let b = a + 1; b < i && !mixture; b++) {
        const A = pal[a]!.c;
        const B = pal[b]!.c;
        const v = [B[0]! - A[0]!, B[1]! - A[1]!, B[2]! - A[2]!];
        const vv = v[0]! ** 2 + v[1]! ** 2 + v[2]! ** 2;
        const t = ((c[0]! - A[0]!) * v[0]! + (c[1]! - A[1]!) * v[1]! + (c[2]! - A[2]!) * v[2]!) / vv;
        if (t <= 0.05 || t >= 0.95) continue;
        if (Math.hypot(c[0]! - A[0]! - v[0]! * t, c[1]! - A[1]! - v[1]! * t, c[2]! - A[2]! - v[2]! * t) < 14) mixture = true;
      }
    }
    if (!mixture) keep.push(c);
  }
  return keep;
}

/** หน้ากากขอบจากภาพเดิม 0–255 (ความต่างกับเพื่อนบ้านสูงสุด ≥48 = ขอบเต็มที่, ≤24 = ไม่ใช่ขอบ เช่นไล่สีหรือพื้นเรียบ) */
export function edgeMask(rgb: Uint8Array, w: number, h: number): Uint8Array {
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      let mx = 0;
      if (x > 0) for (let c = 0; c < 3; c++) mx = Math.max(mx, Math.abs(rgb[i + c]! - rgb[i - 3 + c]!));
      if (x < w - 1) for (let c = 0; c < 3; c++) mx = Math.max(mx, Math.abs(rgb[i + c]! - rgb[i + 3 + c]!));
      if (y > 0) for (let c = 0; c < 3; c++) mx = Math.max(mx, Math.abs(rgb[i + c]! - rgb[i - 3 * w + c]!));
      if (y < h - 1) for (let c = 0; c < 3; c++) mx = Math.max(mx, Math.abs(rgb[i + c]! - rgb[i + 3 * w + c]!));
      m[y * w + x] = mx >= 48 ? 255 : mx <= 24 ? 0 : Math.round(((mx - 24) / 24) * 255);
    }
  }
  return m;
}

/**
 * คู่สีของแต่ละพิกเซลในภาพเดิม: สองสีในชุดที่พบมากที่สุดในหน้าต่าง 5×5 รอบ ๆ
 * (ขอบตัวเหลืองบนพื้นแดง → คู่ เหลือง/แดง แม้สีส้มในชุดจะอยู่ใกล้สีผสมตรงขอบก็ตาม)
 */
export function localColourPairs(rgb: Uint8Array, w: number, h: number, palette: number[][]): { a: Uint8Array; b: Uint8Array } {
  const n = palette.length;
  const label = new Uint8Array(w * h).fill(255);
  for (let p = 0; p < w * h; p++) {
    let best = 0;
    let bd = Infinity;
    for (let j = 0; j < n; j++) {
      const c = palette[j]!;
      const d = (rgb[p * 3]! - c[0]!) ** 2 + (rgb[p * 3 + 1]! - c[1]!) ** 2 + (rgb[p * 3 + 2]! - c[2]!) ** 2;
      if (d < bd) {
        bd = d;
        best = j;
      }
    }
    if (bd <= 40 * 40) label[p] = best;
  }
  const a = new Uint8Array(w * h);
  const b = new Uint8Array(w * h);
  const cnt = new Int32Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      cnt.fill(0);
      for (let yy = Math.max(0, y - 2); yy <= Math.min(h - 1, y + 2); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(w - 1, x + 2); xx++) {
        const l = label[yy * w + xx]!;
        if (l !== 255) cnt[l]!++;
      }
      let i1 = 0;
      for (let j = 1; j < n; j++) if (cnt[j]! > cnt[i1]!) i1 = j;
      let i2 = i1 === 0 ? 1 : 0;
      for (let j = 0; j < n; j++) if (j !== i1 && cnt[j]! > cnt[i2]!) i2 = j;
      a[y * w + x] = i1;
      b[y * w + x] = cnt[i2]! > 0 ? i2 : 255;
    }
  }
  return { a, b };
}

/**
 * ขอบคมแบบกราฟิก (เขียนทับในบัฟเฟอร์เดิม): ภาพผล W×H, ภาพเดิม lowRgb ขนาด w×h
 * - พิกเซลที่ใกล้สีในชุดมาก (≤8) → เป็นสีนั้นพอดี (ลบนอยส์/สีเพี้ยนในพื้นเรียบ)
 * - ตรงขอบ (หน้ากากขอบจากภาพเดิม): ฉายพิกเซลลงเส้นระหว่าง "คู่สีของบริเวณนั้น" แล้วบีบช่วงผสมด้วยเส้นโค้งชัน → ขอบคม
 * - นอกนั้น (ภาพถ่าย ไล่สี) ไม่แตะ
 * คืนสัดส่วนพิกเซลที่ถูกปรับ
 */
export function snapGraphicEdges(img: Uint8Array, W: number, H: number, palette: number[][], lowRgb: Uint8Array, w: number, h: number, tol = 36, steep = 16): number {
  const n = palette.length;
  if (n < 1) return 0;
  const mask = edgeMask(lowRgb, w, h);
  const pairs = localColourPairs(lowRgb, w, h, palette);
  const s0 = 1 / (1 + Math.exp(steep * 0.5));
  const s1 = 1 / (1 + Math.exp(-steep * 0.5));
  const sx = w / W;
  const sy = h / H;
  let hit = 0;
  for (let Y = 0; Y < H; Y++) {
    const fy = Math.min(h - 1, Math.max(0, (Y + 0.5) * sy - 0.5));
    const my0 = Math.floor(fy);
    const my1 = Math.min(h - 1, my0 + 1);
    const ty = fy - my0;
    const ny = Math.min(h - 1, Math.round(fy));
    for (let X = 0; X < W; X++) {
      const o = (Y * W + X) * 3;
      const r = img[o]!;
      const g = img[o + 1]!;
      const b = img[o + 2]!;
      let i1 = 0;
      let d1 = Infinity;
      for (let j = 0; j < n; j++) {
        const c = palette[j]!;
        const d = (r - c[0]!) ** 2 + (g - c[1]!) ** 2 + (b - c[2]!) ** 2;
        if (d < d1) {
          d1 = d;
          i1 = j;
        }
      }
      if (d1 <= 64) {
        const A = palette[i1]!;
        img[o] = Math.round(A[0]!);
        img[o + 1] = Math.round(A[1]!);
        img[o + 2] = Math.round(A[2]!);
        hit++;
        continue;
      }
      const fx = Math.min(w - 1, Math.max(0, (X + 0.5) * sx - 0.5));
      const mx0 = Math.floor(fx);
      const mx1 = Math.min(w - 1, mx0 + 1);
      const tx = fx - mx0;
      const mk = ((mask[my0 * w + mx0]! * (1 - tx) + mask[my0 * w + mx1]! * tx) * (1 - ty) + (mask[my1 * w + mx0]! * (1 - tx) + mask[my1 * w + mx1]! * tx) * ty) / 255;
      if (mk <= 0.01) continue;
      const li = ny * w + Math.min(w - 1, Math.round(fx));
      const pa = pairs.a[li]!;
      const pb = pairs.b[li]!;
      if (pb === 255) continue;
      const A = palette[pa]!;
      const B = palette[pb]!;
      const vx = B[0]! - A[0]!;
      const vy = B[1]! - A[1]!;
      const vz = B[2]! - A[2]!;
      const vv = vx * vx + vy * vy + vz * vz;
      if (vv < 1) continue;
      const t = Math.min(1, Math.max(0, ((r - A[0]!) * vx + (g - A[1]!) * vy + (b - A[2]!) * vz) / vv));
      // ตรงขอบชัด AI มักทำวงสีเข้ม/อ่อนเกิน (ห่างจากเส้นระหว่างสองสี) → ยอมระยะมากขึ้นตามความเป็นขอบ
      if (Math.hypot(r - A[0]! - vx * t, g - A[1]! - vy * t, b - A[2]! - vz * t) > tol * (1 + 1.2 * mk)) continue;
      const u = (1 / (1 + Math.exp(-steep * (t - 0.5))) - s0) / (s1 - s0);
      const uu = t + (u - t) * mk;
      img[o] = Math.round(A[0]! + vx * uu);
      img[o + 1] = Math.round(A[1]! + vy * uu);
      img[o + 2] = Math.round(A[2]! + vz * uu);
      hit++;
    }
  }
  return hit / (W * H);
}

/** ล้างสีเลอะจาก JPEG: แปลงเป็น YCbCr แล้วเบลอเฉพาะ Cb/Cr (r=1) — ความสว่าง/ขอบตัวหนังสือไม่เบลอ (เขียนทับ) */
export function smoothChroma(rgb: Uint8Array, w: number, h: number, r = 1): void {
  const n = w * h;
  const Y = new Float32Array(n);
  const Cb = new Float32Array(n);
  const Cr = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const R = rgb[i * 3]!;
    const G = rgb[i * 3 + 1]!;
    const B = rgb[i * 3 + 2]!;
    Y[i] = 0.299 * R + 0.587 * G + 0.114 * B;
    Cb[i] = -0.168736 * R - 0.331264 * G + 0.5 * B;
    Cr[i] = 0.5 * R - 0.418688 * G - 0.081312 * B;
  }
  const cb = boxMean(Cb, w, h, r);
  const cr = boxMean(Cr, w, h, r);
  const cl = (v: number) => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));
  for (let i = 0; i < n; i++) {
    rgb[i * 3] = cl(Y[i]! + 1.402 * cr[i]!);
    rgb[i * 3 + 1] = cl(Y[i]! - 0.344136 * cb[i]! - 0.714136 * cr[i]!);
    rgb[i * 3 + 2] = cl(Y[i]! + 1.772 * cb[i]!);
  }
}
