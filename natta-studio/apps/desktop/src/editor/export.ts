import { StaticCanvas, Rect, FabricObject, Group, FabricImage } from 'fabric';
import {
  type DesignDocument,
  type Layer,
  planTiles,
  documentPixelSize,
  walkLayers,
  hasCutLayers,
  cutPathsFromDocument,
  stripCutLayers,
} from '@natta/shared';
import { layerToObject, toFabricFill, getMeta } from './convert';
import { NattaText } from './NattaText';
import { fonts } from './fonts';
import { assets } from '../lib/assets';
import { api } from '../lib/api';
import { bridge, setPngDpi, setJpegDpi, downloadBlob, type RasterExportRequest } from '../lib/platform';

/**
 * ระบบส่งออกงานพิมพ์
 * - เรนเดอร์จากเอกสาร (ไม่ใช่จากหน้าจอ) ด้วย StaticCanvas แยกต่างหาก
 * - งานใหญ่แบ่งเป็นชิ้น (tile) ไม่เกิน 4096 px แล้วประกอบด้วย libvips (Electron/เซิร์ฟเวอร์)
 * - CMYK/TIFF/PDF ประมวลผลด้วย engine (sharp + lcms) เท่านั้น
 */

export type ExportFormat = 'png' | 'jpg' | 'tiff' | 'pdf' | 'svg';

export interface ExportOptions {
  format: ExportFormat;
  dpi: number;
  includeBleed: boolean;
  transparent: boolean;
  colorMode: 'rgb' | 'cmyk';
  jpegQuality: number;
  cropMarks: boolean;
  /** PDF: เส้นไดคัท (เลเยอร์ชื่อ CutContour…) เป็นเส้นเวกเตอร์สี spot แยก ไม่พิมพ์ลงภาพ */
  cutContour?: boolean;
  /** ICC profile: path ในเครื่อง (Electron) หรือ asset id บนเซิร์ฟเวอร์ (เว็บ) */
  iccPath?: string | null;
  iccAssetId?: string | null;
  fileName: string;
  onProgress?: (done: number, total: number, label: string) => void;
}

export interface ExportResult {
  /** path ที่บันทึก (Electron) หรือ blob (เว็บ) */
  path?: string;
  blob?: Blob;
  width: number;
  height: number;
  colorSpace: string;
  tiles: number;
}

/** สร้างวัตถุสำหรับเรนเดอร์ส่งออก (ปิด cache เพื่อความคมชัดที่ความละเอียดสูง) */
async function buildObjects(doc: DesignDocument, includeBackground: boolean, transparent: boolean): Promise<FabricObject[]> {
  const out: FabricObject[] = [];
  const b = doc.bleedMm;
  if (includeBackground && doc.background && !transparent) {
    const fill = toFabricFill(doc.background);
    out.push(
      new Rect({
        left: -b + (doc.size.widthMm + 2 * b) / 2,
        top: -b + (doc.size.heightMm + 2 * b) / 2,
        width: doc.size.widthMm + 2 * b,
        height: doc.size.heightMm + 2 * b,
        fill: fill ?? '#FFFFFF',
        strokeWidth: 0,
        objectCaching: false,
      }),
    );
  }
  for (const l of doc.layers) {
    if (!l.visible) continue;
    const o = await layerToObject(l, assets.resolve);
    disableCache(o);
    out.push(o);
  }
  return out;
}

function disableCache(o: FabricObject) {
  o.objectCaching = false;
  if (o instanceof Group) o.getObjects().forEach(disableCache);
}

function canvasToBlob(el: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => el.toBlob((b) => (b ? resolve(b) : reject(new Error('เรนเดอร์ภาพไม่สำเร็จ (หน่วยความจำไม่พอ)'))), type, quality));
}

/** โหลดฟอนต์ทุกตัวที่ใช้ในเอกสารก่อนเรนเดอร์ */
export async function ensureDocumentFonts(doc: DesignDocument): Promise<string[]> {
  const missing: string[] = [];
  for (const l of walkLayers(doc.layers)) {
    if (l.type !== 'text') continue;
    const ok = await fonts.ensure(l.fontFamily, l.fontWeight);
    if (!ok && !missing.includes(l.fontFamily)) missing.push(l.fontFamily);
  }
  await document.fonts.ready;
  return missing;
}

/**
 * เรนเดอร์พื้นที่ (หน่วย มม.) เป็นชิ้น PNG
 * region: พื้นที่ที่จะส่งออกในพิกัดงาน (มม.)
 */
export async function renderTiles(
  objects: FabricObject[],
  region: { x: number; y: number; width: number; height: number },
  dpi: number,
  onProgress?: (done: number, total: number) => void,
): Promise<{ width: number; height: number; tiles: Array<{ x: number; y: number; blob: Blob }> }> {
  const scale = dpi / 25.4;
  const width = Math.max(1, Math.round(region.width * scale));
  const height = Math.max(1, Math.round(region.height * scale));
  const plan = planTiles(width, height, 4096);
  const el = document.createElement('canvas');
  const canvas = new StaticCanvas(el, { enableRetinaScaling: false, renderOnAddRemove: false, width: 16, height: 16 });
  for (const o of objects) canvas.add(o);
  const tiles: Array<{ x: number; y: number; blob: Blob }> = [];
  try {
    let i = 0;
    for (const t of plan.tiles) {
      canvas.setDimensions({ width: t.width, height: t.height });
      canvas.setViewportTransform([scale, 0, 0, scale, -region.x * scale - t.x, -region.y * scale - t.y]);
      canvas.renderAll();
      tiles.push({ x: t.x, y: t.y, blob: await canvasToBlob(canvas.lowerCanvasEl) });
      onProgress?.(++i, plan.tiles.length);
      // ให้ UI ได้อัปเดต
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    canvas.remove(...canvas.getObjects());
    canvas.dispose();
  }
  return { width, height, tiles };
}

/** ส่งออกงานทั้งชิ้น */
export async function exportDocument(doc: DesignDocument, opt: ExportOptions): Promise<ExportResult | null> {
  if (opt.format === 'svg') {
    const svg = await exportSvg(doc, opt.includeBleed);
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    return saveBlob(blob, `${opt.fileName}.svg`, 'SVG', ['svg'], { width: 0, height: 0, colorSpace: 'vector', tiles: 0 });
  }
  if (opt.format === 'png' && opt.colorMode === 'cmyk') throw new Error('PNG ไม่รองรับ CMYK กรุณาเลือก TIFF, JPG หรือ PDF');
  // เส้นไดคัทเป็น spot color: ดึงเส้นออกมาก่อน แล้วเรนเดอร์ภาพโดยไม่มีเส้นนี้
  const cutPaths = opt.format === 'pdf' && opt.cutContour && hasCutLayers(doc) ? cutPathsFromDocument(doc) : [];
  if (cutPaths.length) doc = stripCutLayers(doc);
  const missing = await ensureDocumentFonts(doc);
  if (missing.length) throw new Error(`ไม่พบฟอนต์: ${missing.join(', ')} กรุณาอัปโหลดฟอนต์ก่อนส่งออก`);
  const b = opt.includeBleed || opt.format === 'pdf' ? doc.bleedMm : 0;
  const region = { x: -b, y: -b, width: doc.size.widthMm + 2 * b, height: doc.size.heightMm + 2 * b };
  const transparent = opt.transparent && opt.format === 'png';
  opt.onProgress?.(0, 1, 'กำลังเตรียมวัตถุ');
  const objects = await buildObjects(doc, true, transparent);
  // พื้นขาวสำหรับไฟล์ที่ไม่โปร่งใส (กรณีไม่มีสีพื้นหลัง)
  if (!transparent && !doc.background) {
    objects.unshift(new Rect({ left: region.x + region.width / 2, top: region.y + region.height / 2, width: region.width, height: region.height, fill: '#FFFFFF', strokeWidth: 0, objectCaching: false }));
  }
  const r = await renderTiles(objects, region, opt.dpi, (d, t) => opt.onProgress?.(d, t + 1, `เรนเดอร์ชิ้นที่ ${d}/${t}`));
  opt.onProgress?.(r.tiles.length, r.tiles.length + 1, 'กำลังประกอบและเข้ารหัสไฟล์');

  const ext = opt.format === 'jpg' ? 'jpg' : opt.format;
  const pdf = opt.format === 'pdf' ? { trimWidthMm: doc.size.widthMm, trimHeightMm: doc.size.heightMm, bleedMm: b, cropMarks: opt.cropMarks, title: doc.name, slug: 'NATTA AI DESIGN STUDIO', ...(cutPaths.length ? { cutPaths } : {}) } : undefined;

  // Electron: ประกอบและเข้ารหัสในเครื่องด้วย libvips
  if (bridge) {
    const req: RasterExportRequest = {
      width: r.width,
      height: r.height,
      tiles: await Promise.all(r.tiles.map(async (t) => ({ x: t.x, y: t.y, data: await t.blob.arrayBuffer() }))),
      format: opt.format,
      dpi: opt.dpi,
      colorMode: opt.colorMode,
      transparent,
      jpegQuality: opt.jpegQuality,
      iccPath: opt.iccPath ?? null,
      pdf,
    };
    const res = await bridge.exportRaster(req, `${opt.fileName}.${ext}`);
    if (!res) return null;
    return { path: res.path, width: res.width, height: res.height, colorSpace: res.colorSpace, tiles: r.tiles.length };
  }

  // เว็บ: RGB PNG/JPG ที่ไม่เกินขีดจำกัด canvas ของเบราว์เซอร์ ประกอบและเข้ารหัสในเบราว์เซอร์ได้ (ฝัง DPI ให้ถูกต้อง)
  const simple = opt.colorMode === 'rgb' && (opt.format === 'png' || opt.format === 'jpg') && browserCanStitch(r.width, r.height);
  if (simple && !(api.loggedIn && r.tiles.length > 1)) {
    let blob = r.tiles.length === 1 ? r.tiles[0]!.blob : await stitchInBrowser(r.width, r.height, r.tiles);
    if (opt.format === 'jpg') {
      const bmp = await createImageBitmap(blob);
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bmp, 0, 0);
      blob = await setJpegDpi(await canvasToBlob(c, 'image/jpeg', opt.jpegQuality / 100), opt.dpi);
    } else {
      blob = await setPngDpi(blob, opt.dpi);
    }
    return saveBlob(blob, `${opt.fileName}.${ext}`, ext.toUpperCase(), [ext], { width: r.width, height: r.height, colorSpace: 'srgb', tiles: r.tiles.length });
  }

  // เว็บ: งานใหญ่/CMYK/TIFF/PDF ให้เซิร์ฟเวอร์ประกอบ (ต้องเข้าสู่ระบบ)
  if (!api.loggedIn) throw new Error('ไฟล์นี้ต้องประมวลผลด้วยเครื่องยนต์งานพิมพ์ (ใช้แอปเดสก์ท็อป หรือเข้าสู่ระบบเซิร์ฟเวอร์)');
  const meta = {
    width: r.width,
    height: r.height,
    format: opt.format,
    dpi: opt.dpi,
    colorMode: opt.colorMode,
    transparent,
    jpegQuality: opt.jpegQuality,
    iccAssetId: opt.iccAssetId ?? null,
    pdf,
    tiles: r.tiles.map((t, i) => ({ field: `t${i}`, x: t.x, y: t.y })),
  };
  const blob = await api.exportOnServer(meta, r.tiles.map((t, i) => ({ field: `t${i}`, blob: t.blob })));
  return saveBlob(blob, `${opt.fileName}.${ext}`, ext.toUpperCase(), [ext], { width: r.width, height: r.height, colorSpace: opt.colorMode === 'cmyk' ? 'cmyk' : 'srgb', tiles: r.tiles.length });
}

/** ขีดจำกัด canvas ของเบราว์เซอร์ (Chrome/Edge/Safari: ด้านละไม่เกิน ~16384 px) */
export function browserCanStitch(w: number, h: number): boolean {
  return w <= 16384 && h <= 16384 && w * h <= 200_000_000;
}

async function stitchInBrowser(width: number, height: number, tiles: Array<{ x: number; y: number; blob: Blob }>): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('หน่วยความจำไม่พอสำหรับประกอบภาพในเบราว์เซอร์ (ใช้แอปเดสก์ท็อป)');
  for (const t of tiles) {
    const bmp = await createImageBitmap(t.blob);
    ctx.drawImage(bmp, t.x, t.y);
    bmp.close();
  }
  return canvasToBlob(c);
}

async function saveBlob(blob: Blob, name: string, filterName: string, exts: string[], info: Omit<ExportResult, 'path' | 'blob'>): Promise<ExportResult | null> {
  if (bridge) {
    const p = await bridge.saveFile(await blob.arrayBuffer(), name, filterName, exts);
    if (!p) return null;
    return { ...info, path: p };
  }
  downloadBlob(blob, name);
  return { ...info, blob };
}

/** ส่งออกเลเยอร์แยกไฟล์ (PNG โปร่งใส ตามขนาดวัตถุจริง) */
export async function exportLayers(doc: DesignDocument, dpi: number, baseName: string, onProgress?: (d: number, t: number, label: string) => void): Promise<{ count: number; folder?: string }> {
  const missing = await ensureDocumentFonts(doc);
  if (missing.length) throw new Error(`ไม่พบฟอนต์: ${missing.join(', ')}`);
  const layers = doc.layers.filter((l) => l.visible);
  let folder: string | undefined;
  if (bridge) {
    const f = await bridge.chooseFolder();
    if (!f) return { count: 0 };
    folder = f;
  }
  let n = 0;
  for (const [i, l] of layers.entries()) {
    onProgress?.(i, layers.length, `เลเยอร์ ${l.name}`);
    const o = await layerToObject(l, assets.resolve);
    disableCache(o);
    const br = o.getBoundingRect();
    const pad = 0.5 + maxStrokeMm(l);
    const region = { x: br.left - pad, y: br.top - pad, width: br.width + 2 * pad, height: br.height + 2 * pad };
    const r = await renderTiles([o], region, dpi);
    let blob: Blob;
    if (r.tiles.length === 1) blob = r.tiles[0]!.blob;
    else if (bridge) {
      const name = `${baseName}-${String(i + 1).padStart(2, '0')}-${safeName(l.name)}.png`;
      // ใช้ engine ประกอบ แล้วบันทึกลงโฟลเดอร์
      const res = await bridge.exportRaster(
        { width: r.width, height: r.height, tiles: await Promise.all(r.tiles.map(async (t) => ({ x: t.x, y: t.y, data: await t.blob.arrayBuffer() }))), format: 'png', dpi, colorMode: 'rgb', transparent: true, jpegQuality: 95, iccPath: null },
        `${folder}/${name}`,
      );
      if (res) n++;
      continue;
    } else throw new Error(`เลเยอร์ "${l.name}" ใหญ่เกินกว่าจะส่งออกในเบราว์เซอร์ (ใช้แอปเดสก์ท็อป)`);
    blob = await setPngDpi(blob, dpi);
    const name = `${baseName}-${String(i + 1).padStart(2, '0')}-${safeName(l.name)}.png`;
    if (bridge && folder) await bridge.writeFileInFolder(folder, name, await blob.arrayBuffer());
    else {
          downloadBlob(blob, name);
      await new Promise((r2) => setTimeout(r2, 250));
    }
    n++;
  }
  onProgress?.(layers.length, layers.length, 'เสร็จสิ้น');
  return { count: n, folder };
}

function maxStrokeMm(l: Layer): number {
  if (l.type === 'text') return Math.max(0, ...l.strokes.map((s) => s.width)) + (l.shadow ? Math.abs(l.shadow.offsetX) + Math.abs(l.shadow.offsetY) + l.shadow.blur : 0);
  if (l.type === 'shape') return l.strokeWidth;
  return l.shadow ? l.shadow.blur + Math.abs(l.shadow.offsetX) + Math.abs(l.shadow.offsetY) : 0;
}

function safeName(s: string) {
  return s.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 40) || 'layer';
}

function bufToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(s);
}

/**
 * ส่งออก SVG
 * - ข้อความเป็นข้อความจริง (ฝังฟอนต์), รูปทรงเป็นเวกเตอร์จริง
 * - รูปภาพถูกฝังเป็นภาพ raster ภายใน SVG (ไม่ใช่เวกเตอร์)
 * - ข้อความที่มีเส้นขอบหลายชั้น: ส่งออกเป็นข้อความซ้อนหลายชั้นเรียงจากเส้นขอบกว้างสุด
 */
export async function exportSvg(doc: DesignDocument, includeBleed: boolean): Promise<string> {
  await ensureDocumentFonts(doc);
  const b = includeBleed ? doc.bleedMm : 0;
  const W = doc.size.widthMm + 2 * b;
  const H = doc.size.heightMm + 2 * b;
  const objects = await buildObjects(doc, true, false);
  // แยกชั้นเส้นขอบข้อความเป็นวัตถุแยก เพื่อให้ SVG แสดงเส้นขอบครบทุกชั้น
  const expanded: FabricObject[] = [];
  for (const o of objects) {
    if (o instanceof NattaText && o.strokes.length > 1) {
      const sorted = [...o.strokes].sort((a, z) => z.width - a.width);
      const scale = o.scaleY || 1;
      for (const s of sorted) {
        const c = (await o.clone()) as NattaText;
        c.set({ fill: s.color, stroke: s.color, strokeWidth: (s.width * 2) / scale, paintFirst: 'stroke', strokeLineJoin: 'round' });
        c.strokes = [];
        if (s !== sorted[0]) c.set({ shadow: null });
        expanded.push(c);
      }
      const top = (await o.clone()) as NattaText;
      top.strokes = [];
      top.set({ stroke: null, strokeWidth: 0, shadow: null });
      expanded.push(top);
    } else expanded.push(o);
  }
  const el = document.createElement('canvas');
  const canvas = new StaticCanvas(el, { enableRetinaScaling: false, renderOnAddRemove: false, width: W, height: H });
  expanded.forEach((o) => canvas.add(o));
  canvas.setViewportTransform([1, 0, 0, 1, b, b]);
  let svg = canvas.toSVG({ width: `${W}mm`, height: `${H}mm`, viewBox: { x: -b, y: -b, width: W, height: H } });
  canvas.dispose();

  // ฝังไฟล์ภาพ (blob URL → data URL) เพื่อให้ไฟล์ SVG ใช้งานได้ด้วยตัวเอง
  const blobUrls = [...new Set(svg.match(/blob:[^"')\s]+/g) ?? [])];
  for (const u of blobUrls) {
    const blob = await fetch(u).then((r) => r.blob());
    const data = `data:${blob.type};base64,${bufToBase64(await blob.arrayBuffer())}`;
    svg = svg.split(u).join(data);
  }
  // ฝังฟอนต์ที่ใช้
  const faces: string[] = [];
  const seen = new Set<string>();
  for (const l of walkLayers(doc.layers)) {
    if (l.type !== 'text') continue;
    const key = `${l.fontFamily}|${l.fontWeight}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const f = await fonts.fontData(l.fontFamily, typeof l.fontWeight === 'number' ? l.fontWeight : l.fontWeight === 'bold' ? 700 : 400);
    if (f) faces.push(`@font-face{font-family:'${l.fontFamily}';font-weight:${l.fontWeight};src:url(data:${f.mime};base64,${bufToBase64(f.data)}) format('truetype');}`);
  }
  if (faces.length) svg = svg.replace(/<defs>/, `<defs><style type="text/css"><![CDATA[${faces.join('')}]]></style>`);
  return svg;
}

/** คำนวณขนาดไฟล์ส่งออก (ไว้แสดงใน dialog) */
export function exportPixelInfo(doc: DesignDocument, dpi: number, includeBleed: boolean) {
  const px = documentPixelSize(doc, dpi, includeBleed);
  const plan = planTiles(px.width, px.height, 4096);
  return { ...px, tiles: plan.tiles.length, megapixels: (px.width * px.height) / 1e6 };
}

/** ข้อความที่จะถูกวาดจริงจากเอกสาร (ใช้ตรวจสอบตัวอักษรก่อนส่งออก) */
export async function renderedTextsFromDocument(doc: DesignDocument): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const l of walkLayers(doc.layers)) {
    if (l.type !== 'text') continue;
    const o = await layerToObject(l, assets.resolve);
    if (o instanceof NattaText) out[l.id] = o._textLines.map((x) => x.join('')).join('\n');
    void getMeta;
    void FabricImage;
  }
  return out;
}

/** ภาพตัวอย่างขนาดเล็กของเอกสาร (ใช้แสดงผล AI/เทมเพลต) */
export async function renderPreview(doc: DesignDocument, maxPx = 360): Promise<string> {
  await ensureDocumentFonts(doc);
  const W = doc.size.widthMm;
  const H = doc.size.heightMm;
  const dpi = (maxPx / Math.max(W, H)) * 25.4;
  const objects = await buildObjects(doc, true, false);
  if (!doc.background) objects.unshift(new Rect({ left: W / 2, top: H / 2, width: W, height: H, fill: '#FFFFFF', strokeWidth: 0 }));
  const r = await renderTiles(objects, { x: 0, y: 0, width: W, height: H }, dpi);
  return URL.createObjectURL(r.tiles[0]!.blob);
}

/**
 * เรนเดอร์งานทั้งชิ้นเป็น PNG ไฟล์เดียว (ใช้จัดหน้าพิมพ์) — รวมระยะตัดตกได้, พื้นขาวถ้างานไม่มีสีพื้น
 * จำกัดตามขนาด canvas ของเบราว์เซอร์ (ด้านละไม่เกิน ~16384 px) — งานใหญ่กว่านั้นให้ลด DPI
 */
export async function renderDocumentPng(doc: DesignDocument, dpi: number, includeBleed: boolean, onProgress?: (d: number, t: number) => void, transparent = false): Promise<{ blob: Blob; width: number; height: number }> {
  const missing = await ensureDocumentFonts(doc);
  if (missing.length) throw new Error(`ไม่พบฟอนต์: ${missing.join(', ')} กรุณาอัปโหลดฟอนต์ก่อน`);
  const b = includeBleed ? doc.bleedMm : 0;
  const region = { x: -b, y: -b, width: doc.size.widthMm + 2 * b, height: doc.size.heightMm + 2 * b };
  const pxW = Math.round((region.width * dpi) / 25.4);
  const pxH = Math.round((region.height * dpi) / 25.4);
  if (!browserCanStitch(pxW, pxH)) throw new Error(`งานใหญ่เกินไปสำหรับจัดหน้าพิมพ์ที่ ${dpi} DPI (${pxW.toLocaleString()}×${pxH.toLocaleString()} px) — ลด DPI`);
  const objects = await buildObjects(doc, true, transparent);
  if (!doc.background && !transparent) objects.unshift(new Rect({ left: region.x + region.width / 2, top: region.y + region.height / 2, width: region.width, height: region.height, fill: '#FFFFFF', strokeWidth: 0, objectCaching: false }));
  const r = await renderTiles(objects, region, dpi, onProgress);
  const blob = r.tiles.length === 1 ? r.tiles[0]!.blob : await stitchInBrowser(r.width, r.height, r.tiles);
  return { blob, width: r.width, height: r.height };
}

/** หมุนภาพ 90° ตามเข็มนาฬิกา (สำหรับวางชิ้นงานแนวขวางบนแผ่น) */
export async function rotateImage90(blob: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.height;
  c.height = bmp.width;
  const g = c.getContext('2d')!;
  g.translate(c.width, 0);
  g.rotate(Math.PI / 2);
  g.drawImage(bmp, 0, 0);
  bmp.close();
  return canvasToBlob(c);
}
