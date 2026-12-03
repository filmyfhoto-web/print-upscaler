import sharp from 'sharp';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

sharp.cache(false);

export interface TileInput {
  x: number;
  y: number;
  /** PNG (หรือรูปแบบที่ sharp อ่านได้) ของชิ้นงาน */
  data: Buffer;
}

export interface StitchOptions {
  width: number;
  height: number;
  tiles: TileInput[];
  /** true = เก็บความโปร่งใส (Transparent PNG) */
  transparent: boolean;
}

export type RasterFormat = 'png' | 'jpg' | 'tiff';
export type ColorMode = 'rgb' | 'cmyk';

export interface EncodeOptions {
  format: RasterFormat;
  dpi: number;
  colorMode: ColorMode;
  jpegQuality?: number;
  /** path ไปยังไฟล์ ICC profile (CMYK) ของโรงพิมพ์ ถ้าไม่ระบุใช้ profile CMYK มาตรฐานของ libvips */
  iccProfilePath?: string | null;
  /** คงพื้นโปร่งใส (เฉพาะ PNG) — ถ้าไม่ระบุ ภาพจะถูกวางบนพื้นขาวและไม่มีช่อง alpha */
  transparent?: boolean;
}

export interface EncodedRaster {
  data: Buffer;
  mime: string;
  ext: string;
  width: number;
  height: number;
  colorSpace: string;
  dpi: number;
}

/**
 * ต่อชิ้นภาพ (Tiled Rendering) เป็นภาพเดียว ใช้ libvips ซึ่งประมวลผลแบบ streaming
 * ไม่จำกัดขนาดแบบ canvas ของเบราว์เซอร์
 */
export async function stitchTiles(opt: StitchOptions): Promise<Buffer> {
  const { width, height, tiles, transparent } = opt;
  if (!tiles.length) throw new Error('ไม่มีชิ้นภาพให้ประกอบ');
  for (const t of tiles) {
    if (t.x < 0 || t.y < 0 || t.x >= width || t.y >= height) throw new Error(`ตำแหน่งชิ้นภาพไม่ถูกต้อง (${t.x},${t.y})`);
  }
  // libvips ประกอบภาพแบบ demand-driven ใช้หน่วยความจำน้อยกว่าการวาดบน canvas เดียว
  const base = sharp({
    create: {
      width,
      height,
      channels: 4,
      background: transparent ? { r: 0, g: 0, b: 0, alpha: 0 } : { r: 255, g: 255, b: 255, alpha: 1 },
    },
    limitInputPixels: false,
  });
  const composed = base.composite(
    tiles.map((t) => ({ input: t.data, left: Math.round(t.x), top: Math.round(t.y), limitInputPixels: false })),
  );
  // ส่งออกเป็น PNG แบบไม่บีบอัดมากเพื่อความเร็ว (เป็นตัวกลาง)
  return composed.png({ compressionLevel: 1 }).toBuffer();
}

/** เข้ารหัสภาพเป็นไฟล์สุดท้าย พร้อมฝังค่า DPI และแปลง CMYK ผ่าน ICC (lcms) */
export async function encodeRaster(input: Buffer, opt: EncodeOptions): Promise<EncodedRaster> {
  if (opt.colorMode === 'cmyk' && opt.format === 'png') {
    throw new Error('PNG ไม่รองรับ CMYK กรุณาเลือก JPG หรือ TIFF');
  }
  let img = sharp(input, { limitInputPixels: false }).withMetadata({ density: opt.dpi });
  if (opt.colorMode === 'cmyk') {
    // CMYK ไม่มีช่องโปร่งใส → วางบนพื้นขาวก่อน
    img = img.flatten({ background: '#ffffff' }).toColourspace('cmyk').withIccProfile(opt.iccProfilePath || 'cmyk');
  } else if (opt.format === 'jpg') {
    img = img.flatten({ background: '#ffffff' }).withIccProfile('srgb');
  } else if (opt.transparent && opt.format === 'png') {
    img = img.withIccProfile('srgb');
  } else {
    img = img.flatten({ background: '#ffffff' }).withIccProfile('srgb');
  }
  let data: Buffer;
  let mime: string;
  let ext: string;
  switch (opt.format) {
    case 'png':
      data = await img.png({ compressionLevel: 6 }).toBuffer();
      mime = 'image/png';
      ext = 'png';
      break;
    case 'jpg':
      data = await img.jpeg({ quality: opt.jpegQuality ?? 95, chromaSubsampling: '4:4:4', mozjpeg: false }).toBuffer();
      mime = 'image/jpeg';
      ext = 'jpg';
      break;
    case 'tiff':
      data = await img.tiff({ compression: 'lzw', xres: opt.dpi / 25.4, yres: opt.dpi / 25.4, resolutionUnit: 'inch' }).toBuffer();
      mime = 'image/tiff';
      ext = 'tif';
      break;
  }
  const meta = await sharp(data, { limitInputPixels: false }).metadata();
  return {
    data,
    mime,
    ext,
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    colorSpace: meta.space ?? 'unknown',
    dpi: meta.density ?? opt.dpi,
  };
}

/** เขียน ICC profile ที่ผู้ใช้อัปโหลดลงไฟล์ชั่วคราว (sharp ต้องการ path) */
export async function writeTempIcc(icc: Buffer): Promise<string> {
  validateIcc(icc);
  const p = path.join(os.tmpdir(), `natta-icc-${process.pid}-${Date.now()}.icc`);
  await fs.writeFile(p, icc);
  return p;
}

/** ตรวจว่าเป็นไฟล์ ICC จริงและเป็น CMYK */
export function validateIcc(icc: Buffer): { colorSpace: string; description: string } {
  if (icc.length < 132 || icc.toString('ascii', 36, 40) !== 'acsp') throw new Error('ไฟล์ ICC profile ไม่ถูกต้อง');
  const colorSpace = icc.toString('ascii', 16, 20).trim();
  if (colorSpace !== 'CMYK') throw new Error(`ICC profile นี้เป็น ${colorSpace} ไม่ใช่ CMYK`);
  const m = icc.toString('latin1').match(/[ -~]{6,64}/g) ?? [];
  return { colorSpace, description: m.find((s) => /[a-z]{3}/i.test(s) && !/^(desc|mluc|text|prtr|acsp)/.test(s)) ?? '' };
}

export interface ImageProbe {
  width: number;
  height: number;
  format: string;
  hasAlpha: boolean;
  space: string;
  density: number | null;
}

export async function probeImage(data: Buffer): Promise<ImageProbe> {
  const m = await sharp(data, { limitInputPixels: false }).metadata();
  if (!m.width || !m.height) throw new Error('อ่านขนาดภาพไม่ได้');
  // ภาพที่มี EXIF orientation 5-8 จะหมุน 90° → สลับด้าน
  const rotated = (m.orientation ?? 1) >= 5;
  return {
    width: rotated ? m.height : m.width,
    height: rotated ? m.width : m.height,
    format: m.format ?? 'unknown',
    hasAlpha: !!m.hasAlpha,
    space: m.space ?? 'unknown',
    density: m.density ?? null,
  };
}

/** ย่อภาพเพื่อส่งให้ AI วิเคราะห์ (ลดค่าใช้จ่ายและไม่ส่งไฟล์ความละเอียดสูงออกไป) */
export async function downscaleForAi(data: Buffer, maxSide = 1024): Promise<{ data: Buffer; mime: 'image/jpeg' }> {
  const out = await sharp(data, { limitInputPixels: false })
    .rotate()
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 82 })
    .toBuffer();
  return { data: out, mime: 'image/jpeg' };
}

/** สร้างภาพย่อ (thumbnail) */
export async function makeThumbnail(data: Buffer, maxSide = 512): Promise<Buffer> {
  return sharp(data, { limitInputPixels: false })
    .rotate()
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();
}
