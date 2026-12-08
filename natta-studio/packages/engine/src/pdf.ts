import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames as Ops,
  rgb,
  StandardFonts,
  type PDFPage,
} from 'pdf-lib';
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
  /**
   * เส้นไดคัท (พิกัด มม. จากมุมซ้ายบนของ trim) — เขียนเป็นเส้นเวกเตอร์สี spot "CutContour" (100% Magenta สำรอง) แบบ overprint
   * ไม่ถูกพิมพ์ลงภาพ ใช้กับ RIP/เครื่องตัดที่อ่าน spot color
   */
  cutPaths?: PdfCutPath[];
  /** ชื่อสี spot ของเส้นตัด (ค่าเริ่มต้น CutContour) */
  cutSpotName?: string;
}

export type PdfCutPath = Array<{ op: 'M' | 'L' | 'C' | 'Z'; p: number[] }>;

const CUT_ARITY: Record<string, number> = { M: 2, L: 2, C: 6, Z: 0 };

/** ตรวจรูปแบบเส้นไดคัทที่รับจากภายนอก (หน้าจอ/เครือข่าย) ก่อนเขียนลง PDF */
export function sanitizeCutPaths(paths: unknown): PdfCutPath[] {
  if (!Array.isArray(paths)) throw new Error('ข้อมูลเส้นไดคัทไม่ถูกต้อง');
  if (paths.length > 5000) throw new Error('เส้นไดคัทมากเกินไป');
  let total = 0;
  return paths.map((path) => {
    if (!Array.isArray(path)) throw new Error('ข้อมูลเส้นไดคัทไม่ถูกต้อง');
    total += path.length;
    if (total > 500_000) throw new Error('เส้นไดคัทละเอียดเกินไป');
    return path.map((seg: { op?: unknown; p?: unknown }) => {
      const op = String(seg?.op);
      const p = seg?.p;
      if (!(op in CUT_ARITY) || !Array.isArray(p) || p.length !== CUT_ARITY[op] || !p.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6)) {
        throw new Error('ข้อมูลเส้นไดคัทไม่ถูกต้อง');
      }
      return { op: op as 'M' | 'L' | 'C' | 'Z', p: p as number[] };
    });
  });
}

/** เขียนเส้นไดคัทเป็น Separation color space (spot) + overprint ลงหน้า PDF */
function drawCutContour(pdf: PDFDocument, page: PDFPage, paths: PdfCutPath[], toPt: (x: number, y: number) => [number, number], spot: string) {
  const ctx = pdf.context;
  // tint 0 → ไม่มีหมึก, tint 1 → Magenta 100% (สีสำรองสำหรับแสดงผล)
  const tint = ctx.obj({ FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: [0, 1, 0, 0], N: 1 });
  const cs = ctx.obj([PDFName.of('Separation'), PDFName.of(spot), PDFName.of('DeviceCMYK'), tint]);
  const gs = ctx.obj({ Type: 'ExtGState', OP: true, op: true, OPM: 1 });
  const { Resources } = page.node.normalizedEntries();
  let csDict = Resources.lookupMaybe(PDFName.of('ColorSpace'), PDFDict);
  if (!csDict) {
    csDict = ctx.obj({});
    Resources.set(PDFName.of('ColorSpace'), csDict);
  }
  csDict.set(PDFName.of('CutCS'), ctx.register(cs));
  page.node.setExtGState(PDFName.of('CutGS'), ctx.register(gs));
  const n = (v: number) => PDFNumber.of(Math.round(v * 1000) / 1000);
  const ops: PDFOperator[] = [
    PDFOperator.of(Ops.PushGraphicsState),
    PDFOperator.of(Ops.SetGraphicsStateParams, [PDFName.of('CutGS')]),
    PDFOperator.of(Ops.StrokingColorspace, [PDFName.of('CutCS')]),
    PDFOperator.of(Ops.StrokingColorN, [PDFNumber.of(1)]),
    PDFOperator.of(Ops.SetLineWidth, [PDFNumber.of(0.25)]),
    PDFOperator.of(Ops.SetLineJoinStyle, [PDFNumber.of(1)]),
  ];
  for (const path of paths) {
    for (const s of path) {
      if (s.op === 'Z') {
        ops.push(PDFOperator.of(Ops.ClosePath));
        continue;
      }
      const pts: number[] = [];
      for (let k = 0; k + 1 < s.p.length; k += 2) pts.push(...toPt(s.p[k]!, s.p[k + 1]!));
      if (s.op === 'M') ops.push(PDFOperator.of(Ops.MoveTo, pts.map(n)));
      else if (s.op === 'L') ops.push(PDFOperator.of(Ops.LineTo, pts.map(n)));
      else ops.push(PDFOperator.of(Ops.AppendBezierCurve, pts.map(n)));
    }
  }
  ops.push(PDFOperator.of(Ops.StrokePath), PDFOperator.of(Ops.PopGraphicsState));
  page.pushOperators(...ops);
  // ชื่อ spot ไว้ในข้อมูลเอกสาร ให้ตรวจได้ง่าย
  pdf.setKeywords([`spot:${spot}`]);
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

  if (opt.cutPaths?.length) {
    const top = trimY + trimH;
    const spot = (opt.cutSpotName ?? 'CutContour').replace(/[^A-Za-z0-9_-]/g, '') || 'CutContour';
    drawCutContour(pdf, page, sanitizeCutPaths(opt.cutPaths), (x, y) => [trimX + x * MM_TO_PT, top - y * MM_TO_PT], spot);
  }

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
