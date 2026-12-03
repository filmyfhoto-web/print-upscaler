import { z } from 'zod';
import { DesignDocumentSchema, type DesignDocument, collectAssetRefs } from './document';

/**
 * ไฟล์โปรเจกต์ .natta — เปิดกลับมาแก้ไขทุกเลเยอร์ได้
 * เก็บเอกสาร + ไฟล์ภาพ/ฟอนต์ที่ใช้ (base64) ไว้ในไฟล์เดียว
 */
export const PROJECT_FILE_EXT = 'natta';

export const ProjectMetaSchema = z.object({
  jobNo: z.string().default(''),
  customerName: z.string().default(''),
  status: z.enum(['design', 'review', 'approved', 'waiting_production', 'producing', 'done']).default('design'),
  note: z.string().default(''),
  cloudId: z.string().nullable().default(null),
});
export type ProjectMeta = z.infer<typeof ProjectMetaSchema>;

export const PROJECT_STATUS_LABELS: Record<ProjectMeta['status'], string> = {
  design: 'กำลังออกแบบ',
  review: 'รอลูกค้าตรวจ',
  approved: 'ลูกค้าอนุมัติแล้ว',
  waiting_production: 'รอผลิต',
  producing: 'กำลังผลิต',
  done: 'เสร็จแล้ว',
};

export const EmbeddedAssetSchema = z.object({
  id: z.string(),
  name: z.string().default(''),
  mime: z.string(),
  width: z.number().optional(),
  height: z.number().optional(),
  /** base64 (ไม่มี prefix data:) */
  data: z.string(),
});
export type EmbeddedAsset = z.infer<typeof EmbeddedAssetSchema>;

export const EmbeddedFontSchema = z.object({
  family: z.string(),
  weight: z.string().default('400'),
  style: z.string().default('normal'),
  mime: z.string(),
  data: z.string(),
});
export type EmbeddedFont = z.infer<typeof EmbeddedFontSchema>;

export const ProjectFileSchema = z.object({
  format: z.literal('natta-project'),
  version: z.literal(1),
  savedAt: z.string(),
  app: z.string().default('NATTA AI DESIGN STUDIO'),
  meta: ProjectMetaSchema,
  document: DesignDocumentSchema,
  assets: z.array(EmbeddedAssetSchema).default([]),
  fonts: z.array(EmbeddedFontSchema).default([]),
});
export type ProjectFile = z.infer<typeof ProjectFileSchema>;

export function buildProjectFile(
  document: DesignDocument,
  meta: Partial<ProjectMeta>,
  assets: EmbeddedAsset[],
  fonts: EmbeddedFont[] = [],
): ProjectFile {
  const used = new Set(collectAssetRefs(document));
  const missing = [...used].filter((id) => !assets.some((a) => a.id === id));
  if (missing.length) throw new Error(`ไม่พบไฟล์ภาพที่งานอ้างถึง: ${missing.join(', ')}`);
  return {
    format: 'natta-project',
    version: 1,
    savedAt: new Date().toISOString(),
    app: 'NATTA AI DESIGN STUDIO',
    meta: ProjectMetaSchema.parse(meta),
    document,
    assets: assets.filter((a) => used.has(a.id)),
    fonts,
  };
}

export function parseProjectFile(json: string | unknown): ProjectFile {
  let data: unknown = json;
  if (typeof json === 'string') {
    try {
      data = JSON.parse(json);
    } catch {
      throw new Error('ไฟล์โปรเจกต์เสียหาย (ไม่ใช่ JSON)');
    }
  }
  const res = ProjectFileSchema.safeParse(data);
  if (!res.success) {
    const i = res.error.issues[0];
    throw new Error(`ไฟล์โปรเจกต์ไม่ถูกต้อง: ${i?.path.join('.')} — ${i?.message}`);
  }
  return res.data;
}
