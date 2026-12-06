/**
 * เส้นไดคัทสติกเกอร์: ขยายขอบรูปร่างจากช่องโปร่งใสของภาพ (alpha) ออกไปตามระยะที่กำหนด แล้วลากเป็นเส้นปิด
 * - ใช้ Euclidean distance transform แบบตรง (Felzenszwalb) → ระยะขยายสม่ำเสมอทุกทิศ
 * - เติมรูด้านใน (ไดคัทตัดเฉพาะขอบนอก)
 * - เชื่อมชิ้นที่ห่างกันไม่เกินระยะ bridge ด้วย closing (ขยายแล้วหด)
 * - ลากเส้นตามขอบพิกเซล ใช้จุดกึ่งกลางขอบ แล้วเกลี่ยให้เรียบและลดจำนวนจุด
 * ทำงานบนกริดพิกเซล ผู้เรียกแปลงเป็น มม. เอง (pure TS ทดสอบได้)
 */

export interface DieCutOptions {
  /** ระยะขอบขาวรอบรูป (พิกเซลของกริด) */
  offsetPx: number;
  /** เชื่อมชิ้นที่ห่างกันไม่เกินนี้ (พิกเซล) — 0 = ไม่เชื่อม */
  bridgePx?: number;
  /** alpha ขั้นต่ำที่ถือว่าเป็นเนื้อภาพ (0–255) */
  threshold?: number;
  /** ตัดชิ้นเล็กกว่านี้ทิ้ง (ตารางพิกเซล) */
  minAreaPx?: number;
  /** ความเรียบของเส้น (จำนวนรอบการเกลี่ย) */
  smooth?: number;
  /** ค่าคลาดเคลื่อนการลดจุด (พิกเซล) */
  tolerancePx?: number;
  /** จุดรบกวนเล็กกว่านี้ (จำนวนพิกเซล) ไม่นับเป็นเนื้อภาพ */
  speckPx?: number;
}

export interface Pt {
  x: number;
  y: number;
}

const INF = 1e20;

/** squared EDT 1 มิติ (Felzenszwalb & Huttenlocher) */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    while (s <= z[k]!) {
      k--;
      s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    d[q] = (q - v[k]!) * (q - v[k]!) + f[v[k]!]!;
  }
}

/** ระยะกำลังสองจากแต่ละพิกเซลถึงพิกเซล "เปิด" ที่ใกล้ที่สุด */
export function squaredDistance(on: Uint8Array, w: number, h: number): Float64Array {
  const g = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = on[i] ? 0 : INF;
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = g[y * w + x]!;
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) g[y * w + x] = d[y]!;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = g[y * w + x]!;
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) g[y * w + x] = d[x]!;
  }
  return g;
}

/** ขยาย (r > 0) หรือหด (r < 0) รูปร่างแบบวงกลมรัศมี |r| */
export function morph(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const out = new Uint8Array(w * h);
  if (r === 0) return mask.slice();
  if (r > 0) {
    const d = squaredDistance(mask, w, h);
    const r2 = r * r;
    for (let i = 0; i < w * h; i++) out[i] = d[i]! <= r2 ? 1 : 0;
  } else {
    const inv = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) inv[i] = mask[i] ? 0 : 1;
    const d = squaredDistance(inv, w, h);
    const r2 = r * r;
    for (let i = 0; i < w * h; i++) out[i] = mask[i] && d[i]! > r2 ? 1 : 0;
  }
  return out;
}

/** ลบชิ้นเล็ก ๆ (ฝุ่น/ขอบที่เหลือจากตัดฉาก) ที่มีพิกเซลน้อยกว่า minPx (เชื่อมกัน 8 ทิศ) */
export function removeSpecks(mask: Uint8Array, w: number, h: number, minPx: number): Uint8Array {
  const out = mask.slice();
  const seen = new Uint8Array(w * h);
  const comp: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || seen[s]) continue;
    comp.length = 0;
    seen[s] = 1;
    comp.push(s);
    for (let k = 0; k < comp.length; k++) {
      const i = comp[k]!;
      const x = i % w;
      const y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (mask[j] && !seen[j]) {
            seen[j] = 1;
            comp.push(j);
          }
        }
    }
    if (comp.length < minPx) for (const i of comp) out[i] = 0;
  }
  return out;
}

/** เติมรูด้านใน: พื้นหลังที่ไม่ต่อกับขอบกริดถือเป็นเนื้อภาพ */
export function fillHoles(mask: Uint8Array, w: number, h: number): Uint8Array {
  const outside = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (i: number) => {
    if (!mask[i] && !outside[i]) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (y > 0) push(i - w);
    if (y < h - 1) push(i + w);
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = outside[i] ? 0 : 1;
  return out;
}

/** ลากขอบนอกของทุกชิ้น (mask ต้องไม่มีรู และขอบกริดต้องว่าง) → เส้นปิดตามเข็มนาฬิกา (จุดกึ่งกลางขอบพิกเซล) */
export function traceOutlines(mask: Uint8Array, w: number, h: number): Pt[][] {
  const W1 = w + 1;
  // ขอบที่มีทิศ: เนื้อภาพอยู่ทางขวามือเมื่อเดินตามทิศ (y ลง) → วนตามเข็มบนจอ
  const next = new Map<number, number[]>();
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const a = y0 * W1 + x0;
    const b = y1 * W1 + x1;
    const l = next.get(a);
    if (l) l.push(b);
    else next.set(a, [b]);
  };
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!on(x, y)) continue;
      if (!on(x, y - 1)) add(x, y, x + 1, y);
      if (!on(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!on(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!on(x - 1, y)) add(x, y + 1, x, y);
    }
  const loops: Pt[][] = [];
  for (const start of [...next.keys()]) {
    while (next.get(start)?.length) {
      const verts: number[] = [start];
      let cur = start;
      let prev = -1;
      for (let guard = 0; guard < 4 * w * h + 8; guard++) {
        const outs = next.get(cur)!;
        let pick = 0;
        if (outs.length > 1 && prev >= 0) {
          // จุดที่ชิ้นแตะกันแค่มุม: เลี้ยวขวาก่อน (แยกชิ้นออกจากกัน)
          const dx = (cur % W1) - (prev % W1);
          const dy = Math.floor(cur / W1) - Math.floor(prev / W1);
          let best = -Infinity;
          outs.forEach((b, i) => {
            const ex = (b % W1) - (cur % W1);
            const ey = Math.floor(b / W1) - Math.floor(cur / W1);
            const cross = dx * ey - dy * ex; // > 0 = เลี้ยวขวา (y ลง)
            if (cross > best) {
              best = cross;
              pick = i;
            }
          });
        }
        const nb = outs.splice(pick, 1)[0]!;
        prev = cur;
        cur = nb;
        if (cur === start) break;
        verts.push(cur);
      }
      // จุดกึ่งกลางของแต่ละขอบ → เส้นเฉียงแทนขั้นบันได
      const pts: Pt[] = verts.map((a, i) => {
        const b = verts[(i + 1) % verts.length]!;
        return { x: ((a % W1) + (b % W1)) / 2, y: (Math.floor(a / W1) + Math.floor(b / W1)) / 2 };
      });
      if (pts.length >= 4) loops.push(pts);
    }
  }
  return loops;
}

export function polygonArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[i]!;
    const r = p[(i + 1) % p.length]!;
    a += q.x * r.y - r.x * q.y;
  }
  return a / 2;
}

/** เกลี่ยจุดแบบวงปิด (ค่าเฉลี่ยเคลื่อนที่ 3 จุด) */
export function smoothLoop(p: Pt[], passes: number): Pt[] {
  let cur = p;
  for (let k = 0; k < passes; k++) {
    const n = cur.length;
    cur = cur.map((q, i) => {
      const a = cur[(i - 1 + n) % n]!;
      const b = cur[(i + 1) % n]!;
      return { x: (a.x + 2 * q.x + b.x) / 4, y: (a.y + 2 * q.y + b.y) / 4 };
    });
  }
  return cur;
}

/** ลดจำนวนจุด (Douglas–Peucker) สำหรับเส้นปิด */
export function simplifyLoop(p: Pt[], tol: number): Pt[] {
  if (p.length <= 8) return p;
  // เริ่มจากจุดที่ไกลกันที่สุดสองจุดโดยประมาณ
  let far = 0;
  let best = -1;
  for (let i = 0; i < p.length; i++) {
    const d = (p[i]!.x - p[0]!.x) ** 2 + (p[i]!.y - p[0]!.y) ** 2;
    if (d > best) {
      best = d;
      far = i;
    }
  }
  const keep = new Uint8Array(p.length);
  keep[0] = keep[far] = 1;
  const tol2 = tol * tol;
  const seg = (i0: number, i1: number) => {
    // ช่วง i0 → i1 (วนรอบ)
    const stack: Array<[number, number]> = [[i0, i1]];
    while (stack.length) {
      const [a, b] = stack.pop()!;
      const A = p[a]!;
      const B = p[b % p.length]!;
      const vx = B.x - A.x;
      const vy = B.y - A.y;
      const len2 = vx * vx + vy * vy || 1e-12;
      let mi = -1;
      let md = tol2;
      for (let j = a + 1; j < b; j++) {
        const P = p[j % p.length]!;
        const t = Math.max(0, Math.min(1, ((P.x - A.x) * vx + (P.y - A.y) * vy) / len2));
        const dx = A.x + t * vx - P.x;
        const dy = A.y + t * vy - P.y;
        const d = dx * dx + dy * dy;
        if (d > md) {
          md = d;
          mi = j;
        }
      }
      if (mi >= 0) {
        keep[mi % p.length] = 1;
        stack.push([a, mi], [mi, b]);
      }
    }
  };
  seg(0, far);
  seg(far, p.length);
  return p.filter((_, i) => keep[i]);
}

/**
 * คำนวณเส้นไดคัทจาก alpha (ขนาด w×h) — คืนเส้นปิดในพิกัดของกริดเดิม (อาจติดลบ/เกินขอบเพราะขยายออก)
 */
export function dieCutContours(alpha: ArrayLike<number>, w: number, h: number, opt: DieCutOptions): Pt[][] {
  const thr = opt.threshold ?? 128;
  const bridge = Math.max(0, opt.bridgePx ?? 0);
  const off = Math.max(0, opt.offsetPx);
  const pad = Math.ceil(off + bridge) + 2;
  const W = w + 2 * pad;
  const H = h + 2 * pad;
  let m: Uint8Array = new Uint8Array(W * H);
  let any = false;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (alpha[y * w + x]! >= thr) {
        m[(y + pad) * W + x + pad] = 1;
        any = true;
      }
  if (!any) return [];
  // ตัดจุดรบกวนเล็ก ๆ (ฝุ่น/ขอบนุ่มที่เหลือจากตัดฉาก) ก่อนขยาย
  m = removeSpecks(m, W, H, opt.speckPx ?? Math.max(4, Math.round(w * h * 0.00002)));
  if (bridge > 0) m = morph(morph(m, W, H, off + bridge), W, H, -bridge);
  else if (off > 0) m = morph(m, W, H, off);
  m = fillHoles(m, W, H);
  const minArea = opt.minAreaPx ?? Math.max(16, w * h * 0.0005);
  return traceOutlines(m, W, H)
    .filter((l) => Math.abs(polygonArea(l)) >= minArea)
    .map((l) => simplifyLoop(smoothLoop(l, opt.smooth ?? 3), opt.tolerancePx ?? 0.35).map((q) => ({ x: q.x - pad, y: q.y - pad })));
}

/** แปลงเส้นปิดเป็น SVG path (สเกล/เลื่อนได้) */
export function contoursToPath(loops: Pt[][], scale = 1, dx = 0, dy = 0, digits = 3): string {
  const f = (v: number) => String(Math.round(v * 10 ** digits) / 10 ** digits);
  return loops
    .map((l) => 'M ' + l.map((q, i) => `${i === 1 ? 'L ' : ''}${f(q.x * scale + dx)} ${f(q.y * scale + dy)}`).join(' ') + ' Z')
    .join(' ');
}

export function contoursBounds(loops: Pt[][]): { x: number; y: number; width: number; height: number } | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const l of loops)
    for (const q of l) {
      x0 = Math.min(x0, q.x);
      y0 = Math.min(y0, q.y);
      x1 = Math.max(x1, q.x);
      y1 = Math.max(y1, q.y);
    }
  return x0 === Infinity ? null : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
