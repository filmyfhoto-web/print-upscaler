import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import sharp from 'sharp';

const MM_TO_PT = 72 / 25.4;

export interface RasterPdfOptions {
  /** ภาพทั้งชิ้นรวม bleed แล้ว (JPEG หรือ PNG) */
  image: Buffer;
  /** ขนาดชิ้นงานจริงหลังตัด (มม.) */
  trimWidthMm: number;
  trimHeightMm: number;
  bleedMm: number;
  /** ใส่เส้นตัด (crop marks) รอบงาน */
  cropMarks: boolean;
  title: string;
  author?: string;
  /** ข้อความเล็ก ๆ นอกพื้นที่งาน เช่น เลขที่งาน/ขนาด (ต้องเป็นอักษรละตินเท่านั้น) */
  slug?: string;
}

/**
 * สร้าง PDF สำหรับโรงพิมพ์จากภาพความละเอียดเต็ม
 * - ขนาดหน้า = ขนาดจริง + bleed (+ ขอบสำหรับ crop marks)
 * - ตั้งค่า TrimBox / BleedBox ตามมาตรฐาน PDF/X
 * หมายเหตุ: เนื้อหาเป็นภาพ raster ที่ DPI ที่เลือก (ไม่ใช่ PDF แบบเวกเตอร์)
 */
export async function buildRasterPdf(opt: RasterPdfOptions): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(opt.title);
  pdf.setAuthor(opt.author ?? 'NATTA GROUP');
  pdf.setCreator('NATTA AI DESIGN STUDIO');
  pdf.setProducer('NATTA AI DESIGN STUDIO (pdf-lib)');

  const meta = await sharp(opt.image, { limitInputPixels: false }).metadata();
  const isJpeg = meta.format === 'jpeg';
  const embedded = isJpeg ? await pdf.embedJpg(opt.image) : await pdf.embedPng(opt.image);

  const marks = opt.cropMarks ? 12 : 0; // มม. ขอบรอบนอกสำหรับเส้นตัด
  const bleed = opt.bleedMm;
  const pageW = (opt.trimWidthMm + 2 * (bleed + marks)) * MM_TO_PT;
  const pageH = (opt.trimHeightMm + 2 * (bleed + marks)) * MM_TO_PT;
  const page = pdf.addPage([pageW, pageH]);

  const imgX = marks * MM_TO_PT;
  const imgY = marks * MM_TO_PT;
  const imgW = (opt.trimWidthMm + 2 * bleed) * MM_TO_PT;
  const imgH = (opt.trimHeightMm + 2 * bleed) * MM_TO_PT;
  page.drawImage(embedded, { x: imgX, y: imgY, width: imgW, height: imgH });

  const trimX = (marks + bleed) * MM_TO_PT;
  const trimY = (marks + bleed) * MM_TO_PT;
  const trimW = opt.trimWidthMm * MM_TO_PT;
  const trimH = opt.trimHeightMm * MM_TO_PT;
  page.setTrimBox(trimX, trimY, trimW, trimH);
  page.setBleedBox(imgX, imgY, imgW, imgH);

  if (opt.cropMarks) {
    const len = 8 * MM_TO_PT;
    const gap = (bleed + 1) * MM_TO_PT;
    const t = 0.25;
    const black = rgb(0, 0, 0);
    const corners: Array<[number, number, number, number]> = [
      [trimX, trimY, -1, -1],
      [trimX + trimW, trimY, 1, -1],
      [trimX, trimY + trimH, -1, 1],
      [trimX + trimW, trimY + trimH, 1, 1],
    ];
    for (const [cx, cy, sx, sy] of corners) {
      page.drawLine({ start: { x: cx + sx * gap, y: cy }, end: { x: cx + sx * (gap + len), y: cy }, thickness: t, color: black });
      page.drawLine({ start: { x: cx, y: cy + sy * gap }, end: { x: cx, y: cy + sy * (gap + len) }, thickness: t, color: black });
    }
    if (opt.slug) {
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      const safe = opt.slug.replace(/[^\x20-\x7E]/g, '?');
      page.drawText(safe, { x: trimX, y: 3 * MM_TO_PT, size: 6, font, color: black });
    }
  }

  return Buffer.from(await pdf.save());
}
