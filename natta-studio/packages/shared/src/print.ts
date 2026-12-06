import { type DesignDocument, type ImageLayer, type Layer, walkLayers } from './document';
import { MM_PER_INCH, mmToPx } from './units';
import { findOrphanMarks, normalizeThai } from './thai';

export interface SizePreset {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
  defaultDpi: number;
  group: 'ไวนิล/ป้ายใหญ่' | 'กระดาษ' | 'โปสเตอร์/ภาพ' | 'นามบัตร/สติ๊กเกอร์';
  /** ระยะตัดตก (มม.) ถ้าไม่กำหนด ใช้ค่ามาตรฐานของกลุ่ม */
  bleedMm?: number;
  /** ระยะปลอดภัย (มม.) ถ้าไม่กำหนด คำนวณจากขนาดงาน */
  safeMm?: number;
}

/** ไวนิล: เผื่อตัดตก/พับขอบ 3 ซม. และเว้นจากขอบ 6 ซม. (พื้นที่เจาะตาไก่/เย็บขอบ) */
export const VINYL_BLEED_MM = 30;
export const VINYL_SAFE_MM = 60;

/** ขนาดงานมาตรฐานที่ใช้บ่อยในร้าน */
export const SIZE_PRESETS: SizePreset[] = [
  { id: 'v240x120', label: 'ไวนิล 240 × 120 ซม.', widthMm: 2400, heightMm: 1200, defaultDpi: 100, group: 'ไวนิล/ป้ายใหญ่', bleedMm: VINYL_BLEED_MM, safeMm: VINYL_SAFE_MM },
  { id: 'v250x150', label: 'ไวนิล 250 × 150 ซม.', widthMm: 2500, heightMm: 1500, defaultDpi: 100, group: 'ไวนิล/ป้ายใหญ่', bleedMm: VINYL_BLEED_MM, safeMm: VINYL_SAFE_MM },
  { id: 'v300x100', label: 'ไวนิล 300 × 100 ซม.', widthMm: 3000, heightMm: 1000, defaultDpi: 100, group: 'ไวนิล/ป้ายใหญ่', bleedMm: VINYL_BLEED_MM, safeMm: VINYL_SAFE_MM },
  { id: 'v500x300', label: 'ไวนิล 500 × 300 ซม.', widthMm: 5000, heightMm: 3000, defaultDpi: 72, group: 'ไวนิล/ป้ายใหญ่', bleedMm: VINYL_BLEED_MM, safeMm: VINYL_SAFE_MM },
  { id: 'v600x120', label: 'ไวนิล 600 × 120 ซม.', widthMm: 6000, heightMm: 1200, defaultDpi: 72, group: 'ไวนิล/ป้ายใหญ่', bleedMm: VINYL_BLEED_MM, safeMm: VINYL_SAFE_MM },
  { id: 'v120x240', label: 'ไวนิลแนวตั้ง 120 × 240 ซม.', widthMm: 1200, heightMm: 2400, defaultDpi: 100, group: 'ไวนิล/ป้ายใหญ่', bleedMm: VINYL_BLEED_MM, safeMm: VINYL_SAFE_MM },
  { id: 'rollup', label: 'โรลอัพ 80 × 200 ซม.', widthMm: 800, heightMm: 2000, defaultDpi: 150, group: 'ไวนิล/ป้ายใหญ่' },
  { id: 'a4', label: 'A4 (21 × 29.7 ซม.)', widthMm: 210, heightMm: 297, defaultDpi: 300, group: 'กระดาษ' },
  { id: 'a3', label: 'A3 (29.7 × 42 ซม.)', widthMm: 297, heightMm: 420, defaultDpi: 300, group: 'กระดาษ' },
  { id: 'a2', label: 'A2 (42 × 59.4 ซม.)', widthMm: 420, heightMm: 594, defaultDpi: 200, group: 'กระดาษ' },
  { id: 'a1', label: 'A1 (59.4 × 84.1 ซม.)', widthMm: 594, heightMm: 841, defaultDpi: 150, group: 'กระดาษ' },
  { id: 'p12x18', label: '12 × 18 นิ้ว (ภาพหน้าศพ)', widthMm: 12 * MM_PER_INCH, heightMm: 18 * MM_PER_INCH, defaultDpi: 300, group: 'โปสเตอร์/ภาพ' },
  { id: 'p16x20', label: '16 × 20 นิ้ว', widthMm: 16 * MM_PER_INCH, heightMm: 20 * MM_PER_INCH, defaultDpi: 300, group: 'โปสเตอร์/ภาพ' },
  { id: 'p20x30', label: '20 × 30 นิ้ว', widthMm: 20 * MM_PER_INCH, heightMm: 30 * MM_PER_INCH, defaultDpi: 200, group: 'โปสเตอร์/ภาพ' },
  { id: 'card', label: 'นามบัตร 9 × 5.5 ซม.', widthMm: 90, heightMm: 55, defaultDpi: 300, group: 'นามบัตร/สติ๊กเกอร์' },
  { id: 'sticker13x19', label: 'แผ่นสติ๊กเกอร์ 13 × 19 นิ้ว', widthMm: 13 * MM_PER_INCH, heightMm: 19 * MM_PER_INCH, defaultDpi: 300, group: 'นามบัตร/สติ๊กเกอร์' },
  { id: 'sticker10', label: 'สติ๊กเกอร์ 10 × 10 ซม.', widthMm: 100, heightMm: 100, defaultDpi: 300, group: 'นามบัตร/สติ๊กเกอร์' },
];

/** ระยะปลอดภัยมาตรฐาน: 3% ของด้านสั้น (อย่างน้อย 5 มม.) */
export function defaultSafeMm(widthMm: number, heightMm: number): number {
  return Math.max(5, Math.round(Math.min(widthMm, heightMm) * 0.03));
}

/** ระยะตัดตก/ปลอดภัยของขนาดมาตรฐาน (ใช้ตอนสร้างงานใหม่) */
export function presetMargins(p: Pick<SizePreset, 'group' | 'widthMm' | 'heightMm' | 'bleedMm' | 'safeMm'>): { bleedMm: number; safeMm: number } {
  return {
    bleedMm: p.bleedMm ?? (p.group === 'ไวนิล/ป้ายใหญ่' ? 5 : 3),
    safeMm: p.safeMm ?? defaultSafeMm(p.widthMm, p.heightMm),
  };
}

export const MIN_DPI = 72;
export const MAX_DPI = 300;

/** ขนาดพิกเซลของงานทั้งชิ้น (รวม bleed ถ้าต้องการ) */
export function documentPixelSize(doc: Pick<DesignDocument, 'size' | 'bleedMm'>, dpi: number, includeBleed: boolean) {
  const b = includeBleed ? doc.bleedMm * 2 : 0;
  return {
    width: mmToPx(doc.size.widthMm + b, dpi),
    height: mmToPx(doc.size.heightMm + b, dpi),
  };
}

/** ประมาณหน่วยความจำ (ไบต์) ของภาพ RGBA ขนาดนี้ */
export function estimateRgbaBytes(width: number, height: number): number {
  return width * height * 4;
}

/**
 * Effective DPI ของภาพบนงาน = จำนวนพิกเซลที่ใช้ ÷ ขนาดที่พิมพ์ (นิ้ว)
 * คำนึงถึงการครอปด้วย
 */
export function effectiveDpi(layer: Pick<ImageLayer, 'naturalWidth' | 'naturalHeight' | 'crop' | 'width' | 'height'>): number {
  const srcW = layer.crop?.width ?? layer.naturalWidth;
  const srcH = layer.crop?.height ?? layer.naturalHeight;
  const dpiX = srcW / (layer.width / MM_PER_INCH);
  const dpiY = srcH / (layer.height / MM_PER_INCH);
  return Math.min(dpiX, dpiY);
}

export interface Tile {
  index: number;
  col: number;
  row: number;
  /** ตำแหน่งและขนาดเป็นพิกเซลของภาพผลลัพธ์ */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TilePlan {
  totalWidth: number;
  totalHeight: number;
  cols: number;
  rows: number;
  tiles: Tile[];
}

/**
 * แบ่งภาพขนาดใหญ่เป็นชิ้น (Tiled Rendering) เพื่อไม่ให้เกินขีดจำกัด canvas ของเบราว์เซอร์
 * Chromium จำกัดด้านละ 32767px และพื้นที่ ~268 ล้านพิกเซล จึงใช้ชิ้นละไม่เกิน maxTile
 */
export function planTiles(totalWidth: number, totalHeight: number, maxTile = 4096): TilePlan {
  if (totalWidth <= 0 || totalHeight <= 0) throw new Error('ขนาดภาพต้องมากกว่า 0');
  const cols = Math.ceil(totalWidth / maxTile);
  const rows = Math.ceil(totalHeight / maxTile);
  const tiles: Tile[] = [];
  let index = 0;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * maxTile;
      const y = row * maxTile;
      tiles.push({
        index: index++,
        col,
        row,
        x,
        y,
        width: Math.min(maxTile, totalWidth - x),
        height: Math.min(maxTile, totalHeight - y),
      });
    }
  }
  return { totalWidth, totalHeight, cols, rows, tiles };
}

export type PreflightLevel = 'error' | 'warning' | 'info';

export interface PreflightIssue {
  level: PreflightLevel;
  code: string;
  message: string;
  layerId?: string;
}

export interface PreflightContext {
  /** DPI ที่จะส่งออกจริง */
  exportDpi: number;
  /** ชื่อฟอนต์ที่โหลดพร้อมใช้งานแล้วในเครื่อง */
  availableFonts?: string[];
  /** ข้อความที่แสดงผลจริงจากแคนวาส (ไว้เทียบกับต้นฉบับ) id → text */
  renderedTexts?: Record<string, string>;
}

function bbox(l: Layer) {
  return { x1: l.x, y1: l.y, x2: l.x + l.width, y2: l.y + l.height };
}

/**
 * ตรวจสอบงานก่อนพิมพ์ (Preflight)
 * - ขนาดจริง / DPI / หน่วยความจำ
 * - Effective DPI ของภาพแต่ละรูป
 * - ฟอนต์ครบหรือไม่
 * - ข้อความต้นฉบับครบทุกตัวอักษร และสระ/วรรณยุกต์ถูกตำแหน่ง
 * - วัตถุสำคัญอยู่ใน Safe Zone / ข้อความล้นขอบงาน
 */
export function preflight(doc: DesignDocument, ctx: PreflightContext): PreflightIssue[] {
  const issues: PreflightIssue[] = [];
  const { exportDpi } = ctx;
  const px = documentPixelSize(doc, exportDpi, true);

  issues.push({
    level: 'info',
    code: 'size',
    message: `ขนาดงานจริง ${(doc.size.widthMm / 10).toFixed(1)} × ${(doc.size.heightMm / 10).toFixed(1)} ซม. + ตัดตก ${doc.bleedMm} มม. ต่อด้าน = ${px.width.toLocaleString()} × ${px.height.toLocaleString()} px ที่ ${exportDpi} DPI`,
  });

  if (exportDpi < MIN_DPI) {
    issues.push({ level: 'error', code: 'dpi-low', message: `DPI ส่งออก (${exportDpi}) ต่ำกว่า ${MIN_DPI}` });
  }
  const megapixels = (px.width * px.height) / 1e6;
  if (megapixels > 120) {
    issues.push({
      level: 'info',
      code: 'tiled',
      message: `ไฟล์ใหญ่ ${megapixels.toFixed(0)} ล้านพิกเซล จะประมวลผลแบบแบ่งชิ้น (Tiled Rendering)`,
    });
  }
  if (doc.bleedMm <= 0) {
    issues.push({ level: 'warning', code: 'no-bleed', message: 'ไม่ได้ตั้งค่าระยะตัดตก (Bleed)' });
  }

  const required = doc.requiredTexts.map((t) => normalizeThai(t.trim())).filter(Boolean);
  const allTexts: string[] = [];
  const fonts = new Set((ctx.availableFonts ?? []).map((f) => f.toLowerCase()));
  const safe = {
    x1: doc.safeMm,
    y1: doc.safeMm,
    x2: doc.size.widthMm - doc.safeMm,
    y2: doc.size.heightMm - doc.safeMm,
  };

  for (const l of walkLayers(doc.layers)) {
    if (!l.visible) continue;
    if (l.type === 'image') {
      const dpi = effectiveDpi(l);
      const target = Math.min(exportDpi, 150);
      if (dpi < Math.min(72, target * 0.5)) {
        issues.push({ level: 'error', code: 'img-dpi', layerId: l.id, message: `ภาพ "${l.name || l.id}" ความละเอียดจริง ${Math.round(dpi)} DPI ต่ำมาก จะพิมพ์แตก` });
      } else if (dpi < target * 0.8) {
        issues.push({ level: 'warning', code: 'img-dpi', layerId: l.id, message: `ภาพ "${l.name || l.id}" ความละเอียดจริง ${Math.round(dpi)} DPI (แนะนำ ≥ ${Math.round(target * 0.8)})` });
      }
    }
    if (l.type === 'text') {
      const text = normalizeThai(l.text);
      allTexts.push(text);
      if (ctx.availableFonts && !fonts.has(l.fontFamily.toLowerCase())) {
        issues.push({ level: 'error', code: 'font-missing', layerId: l.id, message: `ไม่พบฟอนต์ "${l.fontFamily}" ในเครื่อง (ข้อความ "${l.text.slice(0, 20)}")` });
      }
      const orphans = findOrphanMarks(l.text);
      if (orphans.length) {
        issues.push({ level: 'error', code: 'thai-orphan', layerId: l.id, message: `ข้อความ "${l.text.slice(0, 20)}" มีสระ/วรรณยุกต์ลอยไม่มีพยัญชนะ ${orphans.length} ตำแหน่ง` });
      }
      if (normalizeThai(l.text) !== l.text) {
        issues.push({ level: 'warning', code: 'thai-order', layerId: l.id, message: `ข้อความ "${l.text.slice(0, 20)}" ลำดับสระ/วรรณยุกต์ไม่มาตรฐาน (อาจแสดงผลผิด) กด "แก้ลำดับอักษรไทย" ได้` });
      }
      const rendered = ctx.renderedTexts?.[l.id];
      if (rendered !== undefined && rendered !== l.text) {
        issues.push({ level: 'error', code: 'text-mismatch', layerId: l.id, message: `ข้อความที่แสดงบนแคนวาสไม่ตรงกับต้นฉบับ: "${l.text.slice(0, 30)}"` });
      }
      if (l.fontSize < 6) {
        issues.push({ level: 'warning', code: 'text-small', layerId: l.id, message: `ข้อความ "${l.text.slice(0, 20)}" เล็กกว่า 6pt อาจอ่านไม่ออก` });
      }
    }
    if (l.role !== 'background' && l.rotation === 0 && (l.type === 'text' || l.role === 'logo')) {
      const b = bbox(l);
      const W = doc.size.widthMm;
      const H = doc.size.heightMm;
      if (l.type === 'text' && (b.x1 < -0.5 || b.y1 < -0.5 || b.x2 > W + 0.5 || b.y2 > H + 0.5)) {
        const out = b.x2 <= 0 || b.y2 <= 0 || b.x1 >= W || b.y1 >= H;
        issues.push({
          level: out ? 'error' : 'warning',
          code: 'text-outside',
          layerId: l.id,
          message: out
            ? `ข้อความ "${l.text.slice(0, 20)}" อยู่นอกขอบงานทั้งหมด จะไม่ถูกพิมพ์`
            : `ข้อความ "${l.text.slice(0, 20)}" ล้นออกนอกขอบงาน ส่วนที่เกินจะถูกตัดหาย`,
        });
      } else if (b.x1 < safe.x1 - 0.01 || b.y1 < safe.y1 - 0.01 || b.x2 > safe.x2 + 0.01 || b.y2 > safe.y2 + 0.01) {
        issues.push({ level: 'warning', code: 'safe-zone', layerId: l.id, message: `"${l.name || l.id}" อยู่นอก Safe Zone (${doc.safeMm} มม.) อาจถูกตัดหรือเจาะตาไก่ทับ` });
      }
    }
  }

  const joined = allTexts.join('\n');
  for (const req of required) {
    if (!joined.includes(req)) {
      issues.push({ level: 'error', code: 'required-text', message: `ไม่พบข้อความที่ลูกค้ากำหนด: "${req}"` });
    }
  }

  return issues;
}

export function hasBlockingIssues(issues: PreflightIssue[]): boolean {
  return issues.some((i) => i.level === 'error');
}
