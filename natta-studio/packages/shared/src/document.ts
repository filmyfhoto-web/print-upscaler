import { z } from 'zod';

/**
 * รูปแบบเอกสารงานออกแบบของ NATTA (DesignDocument)
 * - หน่วยตำแหน่ง/ขนาดทั้งหมดเป็น "มิลลิเมตร" ของงานจริง (ไม่ขึ้นกับ DPI)
 * - ขนาดตัวอักษรเก็บเป็น "พอยต์ (pt)"
 * - ทุกวัตถุเป็นเลเยอร์แยกกัน แก้ไขได้ทีละชิ้น
 */

export const DOCUMENT_VERSION = 1 as const;

const hexColor = z
  .string()
  .regex(/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'สีต้องอยู่ในรูปแบบ #RRGGBB');

export const GradientStopSchema = z.object({
  offset: z.number().min(0).max(1),
  color: hexColor,
});

export const GradientSchema = z.object({
  type: z.enum(['linear', 'radial']),
  /** มุมองศาของการไล่สี (linear) 0 = ซ้ายไปขวา, 90 = บนลงล่าง */
  angle: z.number().default(90),
  stops: z.array(GradientStopSchema).min(2),
});
export type Gradient = z.infer<typeof GradientSchema>;

export const FillSchema = z.union([hexColor, GradientSchema]);
export type Fill = z.infer<typeof FillSchema>;

export const ShadowSchema = z.object({
  color: z.string(),
  blur: z.number().min(0),
  offsetX: z.number(),
  offsetY: z.number(),
});
export type Shadow = z.infer<typeof ShadowSchema>;

export const TextStrokeSchema = z.object({
  color: hexColor,
  /** ความหนาเส้นขอบ หน่วยมิลลิเมตร */
  width: z.number().min(0),
});
export type TextStroke = z.infer<typeof TextStrokeSchema>;

export const LayerRoleSchema = z.enum([
  'background',
  'photo',
  'logo',
  'text',
  'frame',
  'graphic',
]);
export type LayerRole = z.infer<typeof LayerRoleSchema>;

const BaseLayer = z.object({
  id: z.string().min(1),
  name: z.string().default(''),
  role: LayerRoleSchema.default('graphic'),
  /** มุมซ้ายบนของกรอบวัตถุ (ก่อนหมุน) หน่วย มม. */
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  rotation: z.number().default(0),
  opacity: z.number().min(0).max(1).default(1),
  locked: z.boolean().default(false),
  visible: z.boolean().default(true),
  flipX: z.boolean().default(false),
  flipY: z.boolean().default(false),
  shadow: ShadowSchema.nullable().optional(),
});

export const TextLayerSchema = BaseLayer.extend({
  type: z.literal('text'),
  text: z.string(),
  fontFamily: z.string().default('Sarabun'),
  /** ขนาดตัวอักษร (pt) */
  fontSize: z.number().positive(),
  fontWeight: z.union([z.number(), z.enum(['normal', 'bold'])]).default(400),
  fontStyle: z.enum(['normal', 'italic']).default('normal'),
  fill: FillSchema.default('#102A43'),
  textAlign: z.enum(['left', 'center', 'right']).default('center'),
  lineHeight: z.number().positive().default(1.3),
  /** ระยะห่างตัวอักษร (1/1000 em แบบเดียวกับ Fabric) */
  charSpacing: z.number().default(0),
  underline: z.boolean().default(false),
  /** เส้นขอบหลายชั้น เรียงจากชั้นนอกสุดไปในสุด */
  strokes: z.array(TextStrokeSchema).default([]),
  /** ความโค้งของข้อความ -100..100 (0 = ตรง, บวก = โค้งขึ้น) */
  curve: z.number().min(-100).max(100).default(0),
});
export type TextLayer = z.infer<typeof TextLayerSchema>;

export const ImageAdjustSchema = z.object({
  brightness: z.number().min(-1).max(1).default(0),
  contrast: z.number().min(-1).max(1).default(0),
  saturation: z.number().min(-1).max(1).default(0),
  blur: z.number().min(0).max(1).default(0),
  grayscale: z.boolean().default(false),
});
export type ImageAdjust = z.infer<typeof ImageAdjustSchema>;

export const ImageLayerSchema = BaseLayer.extend({
  type: z.literal('image'),
  /** อ้างอิงไฟล์ภาพ: "asset:<id>" หรือ data URL */
  src: z.string().min(1),
  /** ขนาดพิกเซลจริงของไฟล์ต้นฉบับ ใช้คำนวณ Effective DPI */
  naturalWidth: z.number().int().positive(),
  naturalHeight: z.number().int().positive(),
  /** พื้นที่ครอปในพิกเซลของไฟล์ต้นฉบับ */
  crop: z
    .object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() })
    .nullable()
    .default(null),
  adjust: ImageAdjustSchema.optional(),
  /** รักษาภาพต้นฉบับ (ห้ามส่งไปให้ AI สร้าง/แก้ใบหน้าใหม่) */
  preserveOriginal: z.boolean().default(false),
  /** มุมโค้งของกรอบภาพ (มม.) */
  cornerRadius: z.number().min(0).default(0),
  /** ทรงของภาพ */
  mask: z.enum(['none', 'circle', 'ellipse']).default('none'),
});
export type ImageLayer = z.infer<typeof ImageLayerSchema>;

export const ShapeLayerSchema = BaseLayer.extend({
  type: z.literal('shape'),
  shape: z.enum(['rect', 'ellipse', 'triangle', 'line', 'polygon', 'path']),
  fill: FillSchema.nullable().default('#3F82C4'),
  stroke: hexColor.nullable().default(null),
  /** ความหนาเส้น (มม.) */
  strokeWidth: z.number().min(0).default(0),
  strokeDash: z.array(z.number()).nullable().default(null),
  cornerRadius: z.number().min(0).default(0),
  /** จุดของ polygon (พิกัด มม. สัมพัทธ์กับกรอบ) */
  points: z.array(z.object({ x: z.number(), y: z.number() })).optional(),
  /** SVG path data (หน่วยสัมพัทธ์กับกรอบ width×height) */
  path: z.string().optional(),
});
export type ShapeLayer = z.infer<typeof ShapeLayerSchema>;

export type GroupLayer = z.infer<typeof BaseLayer> & {
  type: 'group';
  children: Layer[];
};

export type Layer = TextLayer | ImageLayer | ShapeLayer | GroupLayer;

export const GroupLayerSchema: z.ZodType<GroupLayer> = z.lazy(() =>
  BaseLayer.extend({
    type: z.literal('group'),
    children: z.array(LayerSchema),
  }),
) as unknown as z.ZodType<GroupLayer>;

export const LayerSchema: z.ZodType<Layer> = z.lazy(() =>
  z.union([TextLayerSchema, ImageLayerSchema, ShapeLayerSchema, GroupLayerSchema]),
) as unknown as z.ZodType<Layer>;

export const DocumentSizeSchema = z.object({
  widthMm: z.number().positive().max(20000),
  heightMm: z.number().positive().max(20000),
  /** DPI เป้าหมายสำหรับการพิมพ์ 72–300 (หรือสูงกว่าสำหรับงานพิเศษ) */
  dpi: z.number().int().min(72).max(1200),
});
export type DocumentSize = z.infer<typeof DocumentSizeSchema>;

export const GuideSchema = z.object({
  orientation: z.enum(['h', 'v']),
  /** ตำแหน่งเป็น มม. จากขอบซ้าย/บน */
  position: z.number(),
});
export type Guide = z.infer<typeof GuideSchema>;

export const DesignDocumentSchema = z.object({
  format: z.literal('natta-design').default('natta-design'),
  version: z.literal(DOCUMENT_VERSION).default(DOCUMENT_VERSION),
  name: z.string().default('งานใหม่'),
  size: DocumentSizeSchema,
  bleedMm: z.number().min(0).max(100).default(3),
  safeMm: z.number().min(0).max(200).default(10),
  /** สีพื้นของงาน (null = โปร่งใส) */
  background: FillSchema.nullable().default('#FFFFFF'),
  layers: z.array(LayerSchema),
  guides: z.array(GuideSchema).default([]),
  /** ข้อความที่ลูกค้ากำหนด ต้องปรากฏครบทุกตัวอักษรก่อนส่งออก */
  requiredTexts: z.array(z.string()).default([]),
});
export type DesignDocument = z.infer<typeof DesignDocumentSchema>;

/** ตรวจสอบและเติมค่าเริ่มต้นให้เอกสาร (โยน error ภาษาไทยหากไม่ถูกต้อง) */
export function parseDocument(input: unknown): DesignDocument {
  const res = DesignDocumentSchema.safeParse(input);
  if (!res.success) {
    const first = res.error.issues[0];
    throw new Error(`ไฟล์งานไม่ถูกต้อง: ${first?.path.join('.')} — ${first?.message}`);
  }
  return res.data;
}

export function newId(prefix = 'L'): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rnd}`;
}

export function createEmptyDocument(
  name: string,
  widthMm: number,
  heightMm: number,
  dpi = 150,
  bleedMm = 3,
  safeMm?: number,
): DesignDocument {
  return parseDocument({
    name,
    size: { widthMm, heightMm, dpi },
    bleedMm,
    safeMm: safeMm ?? Math.max(5, Math.round(Math.min(widthMm, heightMm) * 0.03)),
    background: '#FFFFFF',
    layers: [],
  });
}

/** วนทุกเลเยอร์รวมถึงในกลุ่ม */
export function* walkLayers(layers: Layer[]): Generator<Layer> {
  for (const l of layers) {
    yield l;
    if (l.type === 'group') yield* walkLayers(l.children);
  }
}

/** เก็บรายการ asset id ที่เอกสารอ้างถึง */
export function collectAssetRefs(doc: DesignDocument): string[] {
  const ids = new Set<string>();
  for (const l of walkLayers(doc.layers)) {
    if (l.type === 'image' && l.src.startsWith('asset:')) ids.add(l.src.slice(6));
  }
  return [...ids];
}
