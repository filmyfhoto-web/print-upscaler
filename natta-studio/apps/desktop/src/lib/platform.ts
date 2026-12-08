/**
 * ส่วนเชื่อมต่อระบบปฏิบัติการ
 * - Electron (Windows/macOS): ใช้ไฟล์ในเครื่องโดยตรง และประมวลผลไฟล์โรงพิมพ์ด้วย engine (libvips) ในเครื่อง
 * - เว็บเบราว์เซอร์: เปิด/บันทึกผ่านการดาวน์โหลด และให้ Backend ประมวลผลไฟล์ขนาดใหญ่/CMYK/PDF
 */

import type { TextRegionInfo, VectorizeOutput, VectorizeParams } from '@natta/shared';
export interface RasterExportRequest {
  width: number;
  height: number;
  tiles: Array<{ x: number; y: number; data: ArrayBuffer }>;
  format: 'png' | 'jpg' | 'tiff' | 'pdf';
  dpi: number;
  colorMode: 'rgb' | 'cmyk';
  transparent: boolean;
  jpegQuality: number;
  iccPath?: string | null;
  pdf?: { trimWidthMm: number; trimHeightMm: number; bleedMm: number; cropMarks: boolean; title: string; slug?: string; cutPaths?: Array<Array<{ op: 'M' | 'L' | 'C' | 'Z'; p: number[] }>> };
}

export interface NattaBridge {
  isElectron: true;
  platform: string;
  openProject(): Promise<{ path: string; content: string } | null>;
  openProjectPath(path: string): Promise<{ path: string; content: string }>;
  saveProject(content: string, suggestedName: string, path?: string | null): Promise<string | null>;
  saveFile(data: ArrayBuffer, suggestedName: string, filterName: string, extensions: string[]): Promise<string | null>;
  chooseFolder(): Promise<string | null>;
  writeFileInFolder(folder: string, name: string, data: ArrayBuffer): Promise<string>;
  exportRaster(req: RasterExportRequest, suggestedName: string): Promise<{ path: string; colorSpace: string; width: number; height: number } | null>;
  pickIccProfile(): Promise<{ path: string; description: string } | null>;
  /** ปรับภาพด้วย libvips ในเครื่อง (ไม่ใช้ AI) */
  processImage(data: ArrayBuffer, ops: unknown[]): Promise<ArrayBuffer>;
  /** อ่านข้อความ/สีในภาพ (OCR ในเครื่อง) — ไม่มี rect = หาทุกบรรทัดในภาพ */
  vectorize(data: ArrayBuffer, opts: VectorizeParams): Promise<VectorizeOutput>;
  analyzeText(data: ArrayBuffer, rect?: { x: number; y: number; width: number; height: number }): Promise<TextRegionInfo[]>;
  /** อ่านชื่อ/น้ำหนักฟอนต์ และตรวจสิทธิ์การฝัง (ปฏิเสธฟอนต์ Restricted) */
  parseFont(data: ArrayBuffer): Promise<{ family: string; weight: number; italic: boolean; thai: boolean; mime: string }>;
  onMenu(cb: (action: string) => void): () => void;
  onOpenFile(cb: (path: string) => void): () => void;
  setDirty(dirty: boolean): void;
}

declare global {
  interface Window {
    natta?: NattaBridge;
  }
}

export const bridge: NattaBridge | null = typeof window !== 'undefined' && window.natta ? window.natta : null;
export const isElectron = !!bridge;

/** ดาวน์โหลดไฟล์ในโหมดเว็บ */
export function downloadBlob(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

/** เลือกไฟล์ในโหมดเว็บ */
export function pickFile(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(input.files ? [...input.files] : []);
    input.click();
  });
}

// --------------------------------------------------------------------------
// ฝังค่า DPI ลงไฟล์ PNG/JPEG ที่เบราว์เซอร์สร้าง (เบราว์เซอร์ใส่ 72 DPI เสมอ)
// --------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** แทรก/แทนที่ chunk pHYs ใน PNG */
export async function setPngDpi(blob: Blob, dpi: number): Promise<Blob> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // 'pHYs'
  dv.setUint32(8, ppm);
  dv.setUint32(12, ppm);
  chunk[16] = 1; // หน่วยเมตร
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  // หาตำแหน่งหลัง IHDR (8 + 25) และตัด pHYs เดิมออก
  const parts: Uint8Array[] = [buf.subarray(0, 33), chunk];
  let p = 33;
  const view = new DataView(buf.buffer, buf.byteOffset);
  while (p < buf.length) {
    const len = view.getUint32(p);
    const type = String.fromCharCode(...buf.subarray(p + 4, p + 8));
    const end = p + 12 + len;
    if (type !== 'pHYs') parts.push(buf.subarray(p, end));
    p = end;
  }
  return new Blob(parts as BlobPart[], { type: 'image/png' });
}

/** ตั้งค่า density ใน JFIF header ของ JPEG (แทรก APP0/JFIF ให้ถ้าไฟล์ไม่มี) */
export async function setJpegDpi(blob: Blob, dpi: number): Promise<Blob> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('ไม่ใช่ไฟล์ JPEG');
  const d = Math.max(1, Math.min(65535, Math.round(dpi)));
  // FF D8 FF E0 len 'JFIF\0' ver(2) units(1) Xdensity(2) Ydensity(2)
  if (buf[2] === 0xff && buf[3] === 0xe0 && String.fromCharCode(...buf.subarray(6, 11)) === 'JFIF\0') {
    buf[13] = 1;
    buf[14] = (d >> 8) & 0xff;
    buf[15] = d & 0xff;
    buf[16] = (d >> 8) & 0xff;
    buf[17] = d & 0xff;
    return new Blob([buf], { type: 'image/jpeg' });
  }
  const app0 = new Uint8Array([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, (d >> 8) & 0xff, d & 0xff, (d >> 8) & 0xff, d & 0xff, 0x00, 0x00]);
  return new Blob([buf.subarray(0, 2), app0, buf.subarray(2)] as BlobPart[], { type: 'image/jpeg' });
}
