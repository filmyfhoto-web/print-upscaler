import type { UpscaleTune } from './upscale';

/**
 * ตั้งค่าขยายภาพอัตโนมัติ — วิเคราะห์ภาพในเครื่อง (ไม่ส่งออกไป) แล้วเลือกประเภทงาน ตัวเลือกเก็บรายละเอียด และความแรง AI
 * - ป้าย/กราฟิก: มีพื้นสีเรียบมาก และสีหลักไม่กี่สีครอบคลุมภาพส่วนใหญ่
 * - มีผิวคน (โทนผิวในบริเวณที่มีรายละเอียด) → รักษาใบหน้าเดิม (จำกัดความแรง AI, ไม่ใช้ขอบคมแบบกราฟิก) — เลือกทางปลอดภัยไว้ก่อน
 * - รอยแตก JPEG (ขอบบล็อก 8×8 ชัดกว่าภายในบล็อก) ในภาพถ่าย → ล้างรอยแตก (งานป้ายใช้ขอบคมแบบกราฟิกจัดการแทน)
 * ทุกค่าเป็นคำแนะนำ ผู้ใช้เปลี่ยนเองได้เสมอ
 */
export interface UpscaleAutoInput {
  /** ภาพย่อ (ด้านยาว ~256 px) RGBA */
  small: { data: ArrayLike<number>; width: number; height: number };
  /** ส่วนกลางของภาพที่ขนาดจริง (ไม่ย่อ) RGBA — ใช้ตรวจรอยบล็อก JPEG */
  crop?: { data: ArrayLike<number>; width: number; height: number };
  mime?: string;
}

export interface UpscaleAutoResult {
  kind: 'sign' | 'photo';
  preserve: boolean;
  strength: number;
  tune: UpscaleTune;
  /** เหตุผลสั้น ๆ แสดงให้ผู้ใช้เห็น */
  reasons: string[];
  stats: { flat: number; coverage: number; skin: number; blockiness: number };
}

export function imageStats(input: UpscaleAutoInput): UpscaleAutoResult['stats'] {
  const { data: d, width: w, height: h } = input.small;
  let flat = 0;
  let skin = 0;
  let n = 0;
  const bins = new Map<number, number>();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if ((d[i + 3] ?? 255) < 128) continue;
      n++;
      const r = d[i]!;
      const g = d[i + 1]!;
      const b = d[i + 2]!;
      let mx = 0;
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ] as const) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = (yy * w + xx) * 4;
        mx = Math.max(mx, Math.abs(r - d[j]!), Math.abs(g - d[j + 1]!), Math.abs(b - d[j + 2]!));
      }
      if (mx <= 6) flat++;
      else if (mx <= 28) {
        // ผิวคนเป็นบริเวณไล่ระดับนุ่ม ๆ — ไม่นับขอบตัดคม (ขอบตัวเหลืองบนแดงของป้ายมีสีคล้ายผิว)
        const Y = 0.299 * r + 0.587 * g + 0.114 * b;
        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        if (Y > 60 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) skin++;
      }
      const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      bins.set(k, (bins.get(k) ?? 0) + 1);
    }
  }
  const top = [...bins.values()].sort((a, b) => b - a).slice(0, 16).reduce((s, v) => s + v, 0);
  let blockiness = 1;
  if (input.crop && input.crop.width >= 32 && input.crop.height >= 32) {
    const { data: c, width: cw, height: ch } = input.crop;
    const L = (x: number, y: number) => {
      const i = (y * cw + x) * 4;
      return 0.299 * c[i]! + 0.587 * c[i + 1]! + 0.114 * c[i + 2]!;
    };
    let edge = 0;
    let ne = 0;
    let inner = 0;
    let ni = 0;
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw - 1; x++) {
        const v = Math.abs(L(x, y) - L(x + 1, y));
        if (v > 40) continue; // ขอบจริงของภาพ ไม่นับ
        if (x % 8 === 7) {
          edge += v;
          ne++;
        } else {
          inner += v;
          ni++;
        }
      }
    }
    blockiness = ne && ni && inner > 0 ? edge / ne / (inner / ni) : 1;
  }
  return { flat: n ? flat / n : 0, coverage: n ? top / n : 0, skin: n ? skin / n : 0, blockiness };
}

export function recommendUpscale(input: UpscaleAutoInput, forceKind?: 'sign' | 'photo'): UpscaleAutoResult {
  const stats = imageStats(input);
  const reasons: string[] = [];
  const preserve = stats.skin >= 0.03;
  // ภาพบุคคลถ่ายฉากเรียบก็มีพื้นเรียบมาก → ถ้ามีผิวคนและสีไม่ได้น้อยแบบกราฟิกจริง ๆ ถือเป็นรูปถ่าย
  const graphicLike = preserve ? stats.coverage >= 0.9 : (stats.flat >= 0.35 && stats.coverage >= 0.5) || stats.coverage >= 0.8;
  const kind = forceKind ?? (graphicLike ? 'sign' : 'photo');
  reasons.push(forceKind ? (kind === 'sign' ? 'งานป้าย/กราฟิก (เลือกไว้)' : 'รูปถ่าย (เลือกไว้)') : graphicLike ? 'ภาพแบบป้าย/กราฟิก (พื้นสีเรียบ สีหลักไม่กี่สี)' : preserve ? 'ภาพถ่ายบุคคล' : 'ภาพถ่าย');
  if (preserve) reasons.push('พบโทนผิวคน → รักษาใบหน้าเดิม (AI ไม่เกิน 60%)');
  const jpeg = kind === 'photo' && (input.mime === 'image/jpeg' || input.mime === undefined) && stats.blockiness >= 1.25;
  if (jpeg) reasons.push('มีรอยแตกจากการบีบอัดไฟล์ → ล้างรอยแตก');
  const tune: UpscaleTune = { colour: true, graphic: kind === 'sign' && !preserve, jpeg };
  if (tune.graphic) reasons.push('ขอบตัวหนังสือคม สีหมึกตรงสีเดิม');
  reasons.push('คงสีเดิม');
  const strength = kind === 'sign' ? (preserve ? 0.6 : 1) : preserve ? 0.5 : 0.7;
  return { kind, preserve, strength, tune, reasons, stats };
}
