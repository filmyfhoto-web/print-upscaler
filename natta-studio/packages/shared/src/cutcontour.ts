/**
 * เส้นไดคัท (CutContour) สำหรับเครื่องตัดสติกเกอร์
 * - เลเยอร์เส้นไดคัท = เลเยอร์รูปทรง path ที่ชื่อขึ้นต้นด้วย "CutContour" (สร้างจาก "สร้างเส้นไดคัท")
 * - ตอนส่งออก PDF: ไม่เรนเดอร์ลงภาพ แต่เขียนเป็นเส้นเวกเตอร์จริงด้วยสี spot ชื่อ "CutContour" (ใช้กับ RIP/เครื่องตัดทั่วไป)
 * - พิกัดทั้งหมดเป็น มม. นับจากมุมซ้ายบนของขนาดงานจริง (trim)
 */
import { z } from 'zod';
import type { DesignDocument, Layer, ShapeLayer } from './document';

export const CUT_LAYER_PREFIX = 'CutContour';
export const CUT_SPOT_NAME = 'CutContour';

export const CutSegmentSchema = z.object({
  op: z.enum(['M', 'L', 'C', 'Z']),
  /** M/L: [x, y] · C: [x1, y1, x2, y2, x, y] · Z: [] */
  p: z.array(z.number().finite()).max(6),
});
export type CutSegment = z.infer<typeof CutSegmentSchema>;
/** เส้นไดคัทหนึ่งชุด (อาจมีหลายวงในชุดเดียว) */
export const CutPathSchema = z.array(CutSegmentSchema).max(200_000);
export type CutPath = z.infer<typeof CutPathSchema>;
export const CutPathsSchema = z.array(CutPathSchema).max(5000);

export function isCutLayer(l: Layer): l is ShapeLayer {
  return l.type === 'shape' && l.name.trim().startsWith(CUT_LAYER_PREFIX);
}

/** มีเส้นไดคัทที่มองเห็นอยู่ในงานหรือไม่ */
export function hasCutLayers(doc: DesignDocument): boolean {
  const walk = (ls: Layer[]): boolean => ls.some((l) => (l.visible && isCutLayer(l)) || (l.type === 'group' && l.visible && walk(l.children)));
  return walk(doc.layers);
}

/** คัดลอกงานโดยตัดเลเยอร์เส้นไดคัทออก (ใช้ตอนเรนเดอร์ภาพพิมพ์ — เส้นตัดไม่ถูกพิมพ์ลงภาพ) */
export function stripCutLayers(doc: DesignDocument): DesignDocument {
  const strip = (ls: Layer[]): Layer[] =>
    ls.filter((l) => !isCutLayer(l)).map((l) => (l.type === 'group' ? { ...l, children: strip(l.children) } : l));
  return { ...doc, layers: strip(doc.layers) };
}

/** อ่าน SVG path data (M L H V C S Q T Z ทั้งตัวใหญ่/เล็ก) เป็นคำสั่งแบบ absolute M/L/C/Z */
export function parseSvgPath(d: string): CutPath {
  const tokens = d.match(/[MLHVCSQTZmlhvcsqtz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const out: CutPath = [];
  let i = 0;
  let cmd = '';
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let lastC: [number, number] | null = null;
  let lastQ: [number, number] | null = null;
  const num = () => {
    const t = tokens[i++];
    const v = Number(t);
    if (t === undefined || !Number.isFinite(v)) throw new Error('เส้น path ไม่ถูกต้อง');
    return v;
  };
  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i]!)) cmd = tokens[i++]!;
    else if (!cmd) throw new Error('เส้น path ไม่ถูกต้อง');
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    switch (C) {
      case 'M': {
        x = ox + num();
        y = oy + num();
        sx = x;
        sy = y;
        out.push({ op: 'M', p: [x, y] });
        cmd = rel ? 'l' : 'L'; // คู่ตัวเลขถัดไปคือ lineTo
        lastC = lastQ = null;
        break;
      }
      case 'L':
        x = ox + num();
        y = oy + num();
        out.push({ op: 'L', p: [x, y] });
        lastC = lastQ = null;
        break;
      case 'H':
        x = ox + num();
        out.push({ op: 'L', p: [x, y] });
        lastC = lastQ = null;
        break;
      case 'V':
        y = oy + num();
        out.push({ op: 'L', p: [x, y] });
        lastC = lastQ = null;
        break;
      case 'C': {
        const x1 = ox + num(), y1 = oy + num(), x2 = ox + num(), y2 = oy + num();
        x = ox + num();
        y = oy + num();
        out.push({ op: 'C', p: [x1, y1, x2, y2, x, y] });
        lastC = [x2, y2];
        lastQ = null;
        break;
      }
      case 'S': {
        const x1 = lastC ? 2 * x - lastC[0] : x;
        const y1 = lastC ? 2 * y - lastC[1] : y;
        const x2 = ox + num(), y2 = oy + num();
        x = ox + num();
        y = oy + num();
        out.push({ op: 'C', p: [x1, y1, x2, y2, x, y] });
        lastC = [x2, y2];
        lastQ = null;
        break;
      }
      case 'Q':
      case 'T': {
        const qx: number = C === 'Q' ? ox + num() : lastQ ? 2 * x - lastQ[0] : x;
        const qy: number = C === 'Q' ? oy + num() : lastQ ? 2 * y - lastQ[1] : y;
        const nx = ox + num();
        const ny = oy + num();
        // แปลงโค้ง Q เป็น C
        out.push({ op: 'C', p: [x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny), nx, ny] });
        x = nx;
        y = ny;
        lastQ = [qx, qy];
        lastC = null;
        break;
      }
      case 'Z':
        out.push({ op: 'Z', p: [] });
        x = sx;
        y = sy;
        lastC = lastQ = null;
        cmd = '';
        continue;
      default:
        throw new Error(`ไม่รองรับคำสั่ง path "${cmd}"`);
    }
  }
  return out;
}

/** กรอบล้อมรอบจุดทั้งหมด (รวมจุดควบคุม) */
export function cutBounds(paths: CutPath[]): { x: number; y: number; width: number; height: number } | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of paths)
    for (const s of p)
      for (let k = 0; k + 1 < s.p.length; k += 2) {
        x0 = Math.min(x0, s.p[k]!);
        x1 = Math.max(x1, s.p[k]!);
        y0 = Math.min(y0, s.p[k + 1]!);
        y1 = Math.max(y1, s.p[k + 1]!);
      }
  return Number.isFinite(x0) ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

export function mapCutPath(p: CutPath, f: (x: number, y: number) => [number, number]): CutPath {
  return p.map((s) => {
    const q: number[] = [];
    for (let k = 0; k + 1 < s.p.length; k += 2) q.push(...f(s.p[k]!, s.p[k + 1]!));
    return { op: s.op, p: q };
  });
}

/**
 * เส้นของเลเยอร์ path หนึ่งชั้นในพิกัดงาน (มม.)
 * ตรงกับที่ Fabric วาด: กรอบของ path ถูกยืดให้เต็มกรอบเลเยอร์ แล้วพลิก/หมุนรอบจุดกึ่งกลาง
 */
export function layerCutPath(l: ShapeLayer): CutPath | null {
  if (!l.path) return null;
  const raw = parseSvgPath(l.path);
  const b = cutBounds([raw]);
  if (!b) return null;
  const sx = b.width > 0 ? l.width / b.width : 1;
  const sy = b.height > 0 ? l.height / b.height : 1;
  const cx = l.x + l.width / 2;
  const cy = l.y + l.height / 2;
  const a = (l.rotation * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return mapCutPath(raw, (px, py) => {
    let lx = (px - b.x) * sx - l.width / 2;
    let ly = (py - b.y) * sy - l.height / 2;
    if (l.flipX) lx = -lx;
    if (l.flipY) ly = -ly;
    return [cx + lx * cos - ly * sin, cy + lx * sin + ly * cos];
  });
}

/** เส้นไดคัททั้งหมดในงาน (เฉพาะที่มองเห็น) */
export function cutPathsFromDocument(doc: DesignDocument): CutPath[] {
  const out: CutPath[] = [];
  const walk = (ls: Layer[]) => {
    for (const l of ls) {
      if (!l.visible) continue;
      if (l.type === 'group') walk(l.children);
      else if (isCutLayer(l)) {
        const p = layerCutPath(l);
        if (p?.length) out.push(p);
      }
    }
  };
  walk(doc.layers);
  return out;
}

/** เขียนกลับเป็น SVG path data */
export function cutPathToSvg(p: CutPath, digits = 3): string {
  const f = (v: number) => +v.toFixed(digits);
  return p.map((s) => (s.op === 'Z' ? 'Z' : `${s.op} ${s.p.map(f).join(' ')}`)).join(' ');
}

/** สร้างเลเยอร์เส้นไดคัทจากเส้นในพิกัดงาน (ใช้กับแผ่นจัดหน้าพิมพ์) */
export function cutLayerFromPath(p: CutPath, name: string, id: string, stroke = '#EC008C', strokeWidth = 0.25): ShapeLayer | null {
  const b = cutBounds([p]);
  if (!b) return null;
  return {
    id,
    name: name.startsWith(CUT_LAYER_PREFIX) ? name : `${CUT_LAYER_PREFIX} ${name}`,
    type: 'shape',
    shape: 'path',
    path: cutPathToSvg(p),
    x: b.x,
    y: b.y,
    width: Math.max(b.width, 0.01),
    height: Math.max(b.height, 0.01),
    rotation: 0,
    opacity: 1,
    locked: false,
    visible: true,
    flipX: false,
    flipY: false,
    shadow: null,
    role: 'graphic',
    fill: null,
    stroke,
    strokeWidth,
    strokeDash: null,
    cornerRadius: 0,
  } as ShapeLayer;
}

/** หมุนเส้นตามเข็มนาฬิกา 90° ภายในชิ้นงานขนาด (กว้าง × สูงเดิม) — ตรงกับ rotateImage90 */
export function rotateCutPath90(p: CutPath, itemHeightMm: number): CutPath {
  return mapCutPath(p, (x, y) => [itemHeightMm - y, x]);
}
