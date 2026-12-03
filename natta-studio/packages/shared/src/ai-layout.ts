import { z } from 'zod';
import {
  type DesignDocument,
  type Layer,
  type TextLayer,
  type ImageLayer,
  type ShapeLayer,
  parseDocument,
  newId,
} from './document';
import { mmToPt } from './units';
import { normalizeThai } from './thai';

/**
 * โครงสร้าง JSON ที่ AI (Claude) ต้องส่งกลับมา
 * ใช้พิกัดเป็น % ของขนาดงาน เพื่อให้ AI คิดง่ายและไม่ผูกกับหน่วย
 * ฟิลด์ทั้งหมดเป็น required + nullable เพื่อรองรับ Structured Outputs แบบ strict
 */

const hex = z.string().describe('สีรูปแบบ #RRGGBB');

export const AiElementSchema = z.object({
  kind: z.enum(['text', 'photo', 'logo', 'shape', 'frame']),
  name: z.string().describe('ชื่อเลเยอร์ภาษาไทยสั้น ๆ'),
  xPct: z.number().describe('ขอบซ้ายของวัตถุ เป็น % ของความกว้างงาน (0-100)'),
  yPct: z.number().describe('ขอบบนของวัตถุ เป็น % ของความสูงงาน (0-100)'),
  wPct: z.number().describe('ความกว้าง เป็น % ของความกว้างงาน'),
  hPct: z.number().describe('ความสูง เป็น % ของความสูงงาน'),
  rotation: z.number().describe('องศาการหมุน ปกติ 0'),
  text: z.string().nullable().describe('ข้อความ (เฉพาะ kind=text) ต้องคัดลอกจากข้อความลูกค้าแบบตรงตัวอักษร'),
  fontFamily: z
    .enum(['Sarabun', 'Prompt', 'Kanit', 'Krub', 'Mitr', 'Chakra Petch', 'Bai Jamjuree', 'Charm', 'Pridi', 'Taviraj'])
    .nullable(),
  fontWeight: z.number().nullable().describe('100-900'),
  fontSizePctOfHeight: z.number().nullable().describe('ความสูงตัวอักษรเป็น % ของความสูงงาน'),
  textAlign: z.enum(['left', 'center', 'right']).nullable(),
  color: hex.nullable().describe('สีตัวอักษร หรือสีเติมของ shape'),
  gradientColors: z.array(hex).nullable().describe('ถ้าต้องการไล่สีตัวอักษร/shape ใส่ 2-3 สี'),
  strokes: z
    .array(z.object({ color: hex, widthPctOfFont: z.number().describe('ความหนาเส้นขอบเป็น % ของขนาดตัวอักษร') }))
    .nullable()
    .describe('เส้นขอบหลายชั้น ชั้นนอกสุดก่อน'),
  shadow: z.boolean().nullable(),
  curve: z.number().nullable().describe('ความโค้งข้อความ -100..100 (0=ตรง)'),
  assetId: z.string().nullable().describe('รหัสภาพ/โลโก้จากรายการที่ให้ไว้ (เฉพาะ photo/logo)'),
  mask: z.enum(['none', 'circle', 'ellipse']).nullable(),
  shape: z.enum(['rect', 'ellipse', 'line']).nullable(),
  strokeColor: hex.nullable(),
  strokeWidthPct: z.number().nullable().describe('ความหนาเส้นของ shape/frame เป็น % ของด้านสั้นของงาน'),
  cornerRadiusPct: z.number().nullable(),
});
export type AiElement = z.infer<typeof AiElementSchema>;

export const AiVariantSchema = z.object({
  title: z.string(),
  concept: z.string().describe('อธิบายแนวคิดการออกแบบสั้น ๆ ภาษาไทย'),
  background: z.object({
    kind: z.enum(['solid', 'gradient', 'generated']),
    colors: z.array(hex).describe('สีพื้น 1 สี (solid) หรือ 2-3 สี (gradient)'),
    angle: z.number(),
    imagePrompt: z
      .string()
      .nullable()
      .describe('ถ้า kind=generated: prompt ภาษาอังกฤษสำหรับสร้างภาพพื้นหลัง ห้ามมีตัวอักษร/ข้อความ/โลโก้/ใบหน้าคน'),
  }),
  elements: z.array(AiElementSchema).describe('เรียงจากล่างสุดไปบนสุด'),
});
export type AiVariant = z.infer<typeof AiVariantSchema>;

export const AiLayoutResponseSchema = z.object({
  variants: z.array(AiVariantSchema),
});
export type AiLayoutResponse = z.infer<typeof AiLayoutResponseSchema>;

export interface AiAssetInfo {
  id: string;
  kind: 'photo' | 'logo' | 'reference';
  width: number;
  height: number;
  name?: string;
}

export interface ConvertOptions {
  name: string;
  widthMm: number;
  heightMm: number;
  dpi: number;
  bleedMm?: number;
  assets: AiAssetInfo[];
  requiredTexts: string[];
  /** ถ้ามีภาพพื้นหลังที่สร้างแล้ว ใส่ asset id */
  generatedBackgroundAssetId?: string | null;
  generatedBackgroundSize?: { width: number; height: number } | null;
}

export interface ConvertReport {
  warnings: string[];
  restoredTexts: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isHex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
const safeHex = (c: unknown, fallback: string) => (isHex(c) ? c.toUpperCase() : fallback);

/**
 * แปลงผลลัพธ์ของ AI เป็นเอกสารที่มีเลเยอร์จริง
 * - ตรวจว่า asset id มีอยู่จริง
 * - ตรวจข้อความลูกค้า: ถ้า AI แก้ข้อความ จะคืนค่าข้อความต้นฉบับให้
 */
export function aiVariantToDocument(variant: AiVariant, opt: ConvertOptions): { document: DesignDocument; report: ConvertReport } {
  const W = opt.widthMm;
  const H = opt.heightMm;
  const short = Math.min(W, H);
  const warnings: string[] = [];
  let restoredTexts = 0;
  const assetMap = new Map(opt.assets.map((a) => [a.id, a]));
  const required = opt.requiredTexts.map((t) => t.trim()).filter(Boolean);
  const usedRequired = new Set<string>();
  const layers: Layer[] = [];

  // พื้นหลัง
  const bg = variant.background;
  const bgColors = bg.colors.filter(isHex);
  let background: DesignDocument['background'] = bgColors[0] ?? '#FFFFFF';
  if (bg.kind === 'gradient' && bgColors.length >= 2) {
    background = {
      type: 'linear',
      angle: Number.isFinite(bg.angle) ? bg.angle : 90,
      stops: bgColors.map((color, i) => ({ offset: i / (bgColors.length - 1), color })),
    };
  }
  if (bg.kind === 'generated') {
    if (opt.generatedBackgroundAssetId && opt.generatedBackgroundSize) {
      layers.push({
        id: newId('bg'),
        name: 'พื้นหลัง AI',
        role: 'background',
        type: 'image',
        src: `asset:${opt.generatedBackgroundAssetId}`,
        naturalWidth: opt.generatedBackgroundSize.width,
        naturalHeight: opt.generatedBackgroundSize.height,
        crop: null,
        x: -(opt.bleedMm ?? 0),
        y: -(opt.bleedMm ?? 0),
        width: W + (opt.bleedMm ?? 0) * 2,
        height: H + (opt.bleedMm ?? 0) * 2,
        rotation: 0,
        opacity: 1,
        locked: true,
        visible: true,
        flipX: false,
        flipY: false,
        preserveOriginal: false,
        cornerRadius: 0,
        mask: 'none',
      } satisfies ImageLayer);
    } else if (bgColors.length >= 2) {
      background = {
        type: 'linear',
        angle: 90,
        stops: bgColors.map((color, i) => ({ offset: i / (bgColors.length - 1), color })),
      };
      warnings.push('ไม่ได้สร้างภาพพื้นหลังด้วย AI (ไม่ได้เปิดใช้หรือเกินงบ) ใช้พื้นไล่สีแทน');
    }
  }

  for (const el of variant.elements) {
    const x = (clamp(el.xPct, -10, 110) / 100) * W;
    const y = (clamp(el.yPct, -10, 110) / 100) * H;
    const w = Math.max(1, (clamp(el.wPct, 0.5, 120) / 100) * W);
    const h = Math.max(1, (clamp(el.hPct, 0.5, 120) / 100) * H);
    const base = {
      id: newId(el.kind === 'text' ? 'txt' : el.kind),
      name: el.name || el.kind,
      x,
      y,
      width: w,
      height: h,
      rotation: Number.isFinite(el.rotation) ? el.rotation : 0,
      opacity: 1,
      locked: false,
      visible: true,
      flipX: false,
      flipY: false,
      shadow: null,
    };

    if (el.kind === 'text') {
      let text = (el.text ?? '').trim();
      if (!text) continue;
      // ตรวจข้อความลูกค้า: ถ้าใกล้เคียงแต่ไม่ตรง → ใช้ต้นฉบับ
      const exact = required.find((r) => r === text);
      if (exact) usedRequired.add(exact);
      else {
        const collapse = (s: string) => normalizeThai(s).replace(/\s+/g, '');
        const match = required.find((r) => collapse(r) === collapse(text));
        if (match) {
          usedRequired.add(match);
          // ต่างกันแค่การขึ้นบรรทัด/เว้นวรรค → ยอมรับ, ถ้าต่างที่ลำดับอักขระ → คืนข้อความต้นฉบับ
          if (text.replace(/\s+/g, '') !== match.replace(/\s+/g, '')) {
            text = match;
            restoredTexts++;
          }
        }
      }
      const fontMm = Math.max(1, ((el.fontSizePctOfHeight ?? 5) / 100) * H);
      const fontPt = mmToPt(fontMm);
      const color = safeHex(el.color, '#102A43');
      const grad = (el.gradientColors ?? []).filter(isHex);
      const layer: TextLayer = {
        ...base,
        role: 'text',
        type: 'text',
        text,
        fontFamily: el.fontFamily ?? 'Sarabun',
        fontSize: Math.round(fontPt * 10) / 10,
        fontWeight: clamp(Math.round((el.fontWeight ?? 600) / 100) * 100, 100, 900),
        fontStyle: 'normal',
        fill:
          grad.length >= 2
            ? { type: 'linear', angle: 90, stops: grad.map((c, i) => ({ offset: i / (grad.length - 1), color: c })) }
            : color,
        textAlign: el.textAlign ?? 'center',
        lineHeight: 1.25,
        charSpacing: 0,
        underline: false,
        strokes: (el.strokes ?? [])
          .filter((s) => isHex(s.color))
          .slice(0, 4)
          .map((s) => ({ color: s.color.toUpperCase(), width: Math.max(0.1, (clamp(s.widthPctOfFont, 0, 40) / 100) * fontMm) })),
        curve: clamp(el.curve ?? 0, -100, 100),
        shadow: el.shadow ? { color: 'rgba(0,0,0,0.45)', blur: fontMm * 0.15, offsetX: fontMm * 0.04, offsetY: fontMm * 0.06 } : null,
      };
      layers.push(layer);
      continue;
    }

    if (el.kind === 'photo' || el.kind === 'logo') {
      const asset = el.assetId ? assetMap.get(el.assetId) : undefined;
      if (!asset || asset.kind === 'reference') {
        warnings.push(`AI อ้างถึงภาพ "${el.assetId ?? '-'}" ที่ไม่มีอยู่ ข้ามวัตถุ "${el.name}"`);
        continue;
      }
      // รักษาสัดส่วนภาพจริง: ปรับกรอบให้พอดีภาพ (contain) ภายในกรอบที่ AI กำหนด
      const ar = asset.width / asset.height;
      let fw = w;
      let fh = w / ar;
      if (fh > h) {
        fh = h;
        fw = h * ar;
      }
      const mask = el.mask ?? 'none';
      if (mask === 'circle') {
        const d = Math.min(fw, fh, Math.max(w, h));
        fw = fh = d;
      }
      const layer: ImageLayer = {
        ...base,
        x: x + (w - fw) / 2,
        y: y + (h - fh) / 2,
        width: fw,
        height: fh,
        role: el.kind,
        type: 'image',
        src: `asset:${asset.id}`,
        naturalWidth: asset.width,
        naturalHeight: asset.height,
        crop: mask === 'circle' ? centerSquareCrop(asset.width, asset.height) : null,
        preserveOriginal: el.kind === 'photo',
        cornerRadius: 0,
        mask,
      };
      layers.push(layer);
      continue;
    }

    // shape / frame
    const grad = (el.gradientColors ?? []).filter(isHex);
    const strokeW = el.strokeWidthPct ? (clamp(el.strokeWidthPct, 0, 20) / 100) * short : 0;
    const layer: ShapeLayer = {
      ...base,
      role: el.kind === 'frame' ? 'frame' : 'graphic',
      type: 'shape',
      shape: el.shape ?? 'rect',
      fill:
        el.kind === 'frame'
          ? null
          : grad.length >= 2
            ? { type: 'linear', angle: 90, stops: grad.map((c, i) => ({ offset: i / (grad.length - 1), color: c })) }
            : safeHex(el.color, '#3F82C4'),
      stroke: isHex(el.strokeColor) ? el.strokeColor.toUpperCase() : el.kind === 'frame' ? '#102A43' : null,
      strokeWidth: el.kind === 'frame' && !strokeW ? short * 0.01 : strokeW,
      strokeDash: null,
      cornerRadius: el.cornerRadiusPct ? (clamp(el.cornerRadiusPct, 0, 50) / 100) * Math.min(w, h) : 0,
    };
    layers.push(layer);
  }

  // ข้อความลูกค้าที่ AI ไม่ได้ใส่ → เพิ่มให้ครบ (ด้านล่างของงาน) และเตือน
  const missing = required.filter((r) => !usedRequired.has(r) && !layers.some((l) => l.type === 'text' && l.text.replace(/\n/g, ' ') === r));
  missing.forEach((text, i) => {
    const fontMm = H * 0.05;
    layers.push({
      id: newId('txt'),
      name: `ข้อความลูกค้า ${i + 1}`,
      role: 'text',
      type: 'text',
      text,
      x: W * 0.1,
      y: H * (0.8 - i * 0.07),
      width: W * 0.8,
      height: fontMm * 1.3,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      flipX: false,
      flipY: false,
      shadow: null,
      fontFamily: 'Sarabun',
      fontSize: Math.round(mmToPt(fontMm)),
      fontWeight: 600,
      fontStyle: 'normal',
      fill: '#102A43',
      textAlign: 'center',
      lineHeight: 1.25,
      charSpacing: 0,
      underline: false,
      strokes: [],
      curve: 0,
    });
    warnings.push(`AI ไม่ได้ใส่ข้อความ "${text.slice(0, 30)}" ระบบเพิ่มให้แล้ว กรุณาจัดตำแหน่ง`);
  });

  const document = parseDocument({
    name: opt.name,
    size: { widthMm: W, heightMm: H, dpi: opt.dpi },
    bleedMm: opt.bleedMm ?? 3,
    safeMm: Math.max(5, Math.round(short * 0.03)),
    background,
    layers,
    requiredTexts: required,
  });
  return { document, report: { warnings, restoredTexts } };
}

export function centerSquareCrop(w: number, h: number) {
  const s = Math.min(w, h);
  return { x: (w - s) / 2, y: (h - s) / 2, width: s, height: s };
}

// ---------------------------------------------------------------------------
// แก้ไขเฉพาะส่วน (AI Region Edit)
// ---------------------------------------------------------------------------

export const AiLayerEditSchema = z.object({
  id: z.string().describe('id ของเลเยอร์ที่จะแก้ (ต้องอยู่ในรายการที่เลือก)'),
  xPct: z.number().nullable(),
  yPct: z.number().nullable(),
  wPct: z.number().nullable(),
  hPct: z.number().nullable(),
  rotation: z.number().nullable(),
  opacity: z.number().nullable().describe('0-1'),
  text: z.string().nullable().describe('ข้อความใหม่ (null = ไม่เปลี่ยน) ห้ามแก้ข้อความลูกค้า'),
  fontFamily: AiElementSchema.shape.fontFamily,
  fontWeight: z.number().nullable(),
  fontSizePctOfHeight: z.number().nullable(),
  textAlign: z.enum(['left', 'center', 'right']).nullable(),
  color: z.string().nullable(),
  gradientColors: z.array(z.string()).nullable(),
  strokes: AiElementSchema.shape.strokes,
  shadow: z.boolean().nullable(),
  curve: z.number().nullable(),
});
export type AiLayerEdit = z.infer<typeof AiLayerEditSchema>;

export const AiEditResponseSchema = z.object({
  summary: z.string().describe('สรุปสิ่งที่แก้ เป็นภาษาไทย'),
  edits: z.array(AiLayerEditSchema),
  removeIds: z.array(z.string()).describe('id ของเลเยอร์ที่เลือกซึ่งควรลบ (ถ้ามี)'),
  additions: z.array(AiElementSchema).describe('วัตถุใหม่ที่จะเพิ่ม (เฉพาะ text/shape/frame)'),
});
export type AiEditResponse = z.infer<typeof AiEditResponseSchema>;

/** สรุปเอกสารเป็นข้อมูลสำหรับ AI (ไม่มีข้อมูลภาพ มีแค่ตำแหน่ง/สี/ข้อความ) */
export function documentToAiSummary(doc: DesignDocument, selectedIds: string[]) {
  const W = doc.size.widthMm;
  const H = doc.size.heightMm;
  const pct = (v: number, of: number) => Math.round((v / of) * 1000) / 10;
  return {
    size: { widthCm: W / 10, heightCm: H / 10 },
    background: doc.background,
    layers: doc.layers.map((l) => ({
      id: l.id,
      selected: selectedIds.includes(l.id),
      type: l.type,
      role: l.role,
      name: l.name,
      xPct: pct(l.x, W),
      yPct: pct(l.y, H),
      wPct: pct(l.width, W),
      hPct: pct(l.height, H),
      rotation: l.rotation,
      ...(l.type === 'text'
        ? { text: l.text, fontFamily: l.fontFamily, fontWeight: l.fontWeight, fontSizePctOfHeight: pct(l.fontSize * (25.4 / 72), H), fill: l.fill, strokes: l.strokes, curve: l.curve }
        : {}),
      ...(l.type === 'shape' ? { shape: l.shape, fill: l.fill, stroke: l.stroke } : {}),
      ...(l.type === 'image' ? { preserveOriginal: l.preserveOriginal } : {}),
    })),
    requiredTexts: doc.requiredTexts,
  };
}

/** นำผลการแก้ไขจาก AI มาใช้กับเอกสาร โดยแก้ได้เฉพาะเลเยอร์ที่ผู้ใช้เลือก */
export function applyAiEdits(doc: DesignDocument, resp: AiEditResponse, selectedIds: string[]): { document: DesignDocument; warnings: string[] } {
  const W = doc.size.widthMm;
  const H = doc.size.heightMm;
  const warnings: string[] = [];
  const allowed = new Set(selectedIds);
  const required = new Set(doc.requiredTexts.map((t) => t.trim()));
  const next: DesignDocument = structuredClone(doc);

  for (const e of resp.edits) {
    if (!allowed.has(e.id)) {
      warnings.push(`AI พยายามแก้เลเยอร์ที่ไม่ได้เลือก (${e.id}) — ไม่อนุญาต`);
      continue;
    }
    const l = next.layers.find((x) => x.id === e.id);
    if (!l) continue;
    if (l.locked) {
      warnings.push(`เลเยอร์ "${l.name}" ถูกล็อกไว้ ข้ามการแก้ไข`);
      continue;
    }
    if (e.xPct !== null) l.x = (e.xPct / 100) * W;
    if (e.yPct !== null) l.y = (e.yPct / 100) * H;
    if (e.wPct !== null && e.wPct > 0) l.width = (e.wPct / 100) * W;
    if (e.hPct !== null && e.hPct > 0) l.height = (e.hPct / 100) * H;
    if (e.rotation !== null) l.rotation = e.rotation;
    if (e.opacity !== null) l.opacity = clamp(e.opacity, 0, 1);
    if (l.type === 'text') {
      if (e.text !== null && e.text !== l.text) {
        if (required.has(l.text.trim()) || required.has(l.text.replace(/\n/g, ' ').trim())) {
          warnings.push(`ไม่เปลี่ยนข้อความลูกค้า "${l.text.slice(0, 30)}" (ป้องกันการแก้ข้อความต้นฉบับ)`);
        } else {
          l.text = e.text;
        }
      }
      if (e.fontFamily) l.fontFamily = e.fontFamily;
      if (e.fontWeight !== null) l.fontWeight = clamp(Math.round(e.fontWeight / 100) * 100, 100, 900);
      if (e.fontSizePctOfHeight !== null && e.fontSizePctOfHeight > 0) l.fontSize = Math.round(mmToPt((e.fontSizePctOfHeight / 100) * H) * 10) / 10;
      if (e.textAlign) l.textAlign = e.textAlign;
      const grad = (e.gradientColors ?? []).filter(isHex);
      if (grad.length >= 2) l.fill = { type: 'linear', angle: 90, stops: grad.map((c, i) => ({ offset: i / (grad.length - 1), color: c.toUpperCase() })) };
      else if (isHex(e.color)) l.fill = e.color.toUpperCase();
      if (e.strokes) {
        const fontMm = l.fontSize * (25.4 / 72);
        l.strokes = e.strokes.filter((s) => isHex(s.color)).slice(0, 4).map((s) => ({ color: s.color.toUpperCase(), width: Math.max(0.1, (clamp(s.widthPctOfFont, 0, 40) / 100) * fontMm) }));
      }
      if (e.shadow !== null) {
        const fontMm = l.fontSize * (25.4 / 72);
        l.shadow = e.shadow ? { color: 'rgba(0,0,0,0.45)', blur: fontMm * 0.15, offsetX: fontMm * 0.04, offsetY: fontMm * 0.06 } : null;
      }
      if (e.curve !== null) l.curve = clamp(e.curve, -100, 100);
    } else if (l.type === 'shape') {
      const grad = (e.gradientColors ?? []).filter(isHex);
      if (grad.length >= 2) l.fill = { type: 'linear', angle: 90, stops: grad.map((c, i) => ({ offset: i / (grad.length - 1), color: c.toUpperCase() })) };
      else if (isHex(e.color)) l.fill = e.color.toUpperCase();
    }
  }

  for (const id of resp.removeIds) {
    if (!allowed.has(id)) continue;
    const l = next.layers.find((x) => x.id === id);
    if (l?.type === 'text' && required.has(l.text.trim())) {
      warnings.push(`ไม่ลบข้อความลูกค้า "${l.text.slice(0, 30)}"`);
      continue;
    }
    next.layers = next.layers.filter((x) => x.id !== id);
  }

  if (resp.additions.length) {
    const fake: AiVariant = { title: '', concept: '', background: { kind: 'solid', colors: ['#FFFFFF'], angle: 0, imagePrompt: null }, elements: resp.additions.filter((a) => a.kind !== 'photo' && a.kind !== 'logo') };
    const added = aiVariantToDocument(fake, { name: doc.name, widthMm: W, heightMm: H, dpi: doc.size.dpi, assets: [], requiredTexts: [] });
    next.layers.push(...added.document.layers);
  }

  return { document: parseDocument(next), warnings };
}
