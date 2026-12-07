import {
  FabricImage,
  FabricObject,
  Rect,
  Ellipse,
  Triangle,
  Line,
  Polygon,
  Path,
  Group,
  Gradient,
  Shadow,
  Color,
  filters,
  util,
} from 'fabric';
import {
  type Layer,
  type TextLayer,
  type ImageLayer,
  type ShapeLayer,
  type GroupLayer,
  type Fill,
  type ImageAdjust,
  ptToMm,
  mmToPt,
} from '@natta/shared';
import { NattaText } from './NattaText';
import { fonts } from './fonts';

/** ข้อมูลเลเยอร์ที่ผูกกับวัตถุ Fabric */
export interface NattaMeta {
  id: string;
  name: string;
  role: Layer['role'];
  type: Layer['type'];
  locked: boolean;
  // image
  src?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  crop?: ImageLayer['crop'];
  adjust?: ImageAdjust;
  preserveOriginal?: boolean;
  mask?: ImageLayer['mask'];
  cornerRadius?: number;
  // shape
  shape?: ShapeLayer['shape'];
  strokeDash?: number[] | null;
}

export type AssetResolver = (src: string) => Promise<string>;

export function getMeta(o: FabricObject): NattaMeta | undefined {
  return (o as unknown as { natta?: NattaMeta }).natta;
}

export function setMeta(o: FabricObject, m: NattaMeta): void {
  (o as unknown as { natta: NattaMeta }).natta = m;
}

// --------------------------------------------------------------------------
// สี / ไล่สี
// --------------------------------------------------------------------------

export function toFabricFill(fill: Fill | null | undefined): string | Gradient<'linear'> | Gradient<'radial'> | null {
  if (!fill) return null;
  if (typeof fill === 'string') return fill;
  const rad = (fill.angle * Math.PI) / 180;
  const cos = Math.cos(rad) / 2;
  const sin = Math.sin(rad) / 2;
  const g =
    fill.type === 'linear'
      ? new Gradient({
          type: 'linear',
          gradientUnits: 'percentage',
          coords: { x1: 0.5 - cos, y1: 0.5 - sin, x2: 0.5 + cos, y2: 0.5 + sin },
          colorStops: fill.stops.map((s) => ({ offset: s.offset, color: s.color })),
        })
      : new Gradient({
          type: 'radial',
          gradientUnits: 'percentage',
          coords: { x1: 0.5, y1: 0.5, r1: 0, x2: 0.5, y2: 0.5, r2: 0.5 },
          colorStops: fill.stops.map((s) => ({ offset: s.offset, color: s.color })),
        });
  (g as unknown as { nattaAngle: number }).nattaAngle = fill.angle;
  return g;
}

export function toHex(c: string): string {
  try {
    const col = new Color(c);
    const hex = col.toHex().toUpperCase();
    return `#${hex.slice(0, 6)}`;
  } catch {
    return '#000000';
  }
}

export function fromFabricFill(fill: unknown): Fill | null {
  if (!fill) return null;
  if (typeof fill === 'string') return toHex(fill);
  if (fill instanceof Gradient) {
    const stops = fill.colorStops.map((s) => ({ offset: s.offset, color: toHex(s.color) })).sort((a, b) => a.offset - b.offset);
    if (stops.length < 2) return stops[0]?.color ?? null;
    return { type: fill.type === 'radial' ? 'radial' : 'linear', angle: (fill as unknown as { nattaAngle?: number }).nattaAngle ?? 90, stops };
  }
  return null;
}

function toShadow(s: Layer['shadow']): Shadow | null {
  if (!s) return null;
  return new Shadow({ color: s.color, blur: s.blur, offsetX: s.offsetX, offsetY: s.offsetY, affectStroke: true });
}

function fromShadow(s: Shadow | null | undefined, scale = 1): Layer['shadow'] {
  if (!s) return null;
  return { color: String(s.color), blur: s.blur * scale, offsetX: s.offsetX * scale, offsetY: s.offsetY * scale };
}

// --------------------------------------------------------------------------
// Layer → Fabric
// --------------------------------------------------------------------------

const TEXT_CONTROLS = { ml: false, mr: false, mt: false, mb: false };

function commonProps(l: Layer) {
  return {
    left: l.x + l.width / 2,
    top: l.y + l.height / 2,
    originX: 'center' as const,
    originY: 'center' as const,
    angle: l.rotation,
    opacity: l.opacity,
    visible: l.visible,
    flipX: l.flipX,
    flipY: l.flipY,
    shadow: toShadow(l.shadow),
  };
}

export function applyLock(o: FabricObject, locked: boolean): void {
  o.set({
    lockMovementX: locked,
    lockMovementY: locked,
    lockRotation: locked,
    lockScalingX: locked,
    lockScalingY: locked,
    hasControls: !locked,
  } as Partial<FabricObject>);
  // ข้อความที่ล็อกแก้ไขไม่ได้ (ต้องตั้งค่าเป็น true/false เสมอ — undefined จะทำให้แก้ไขไม่ได้)
  if ('editable' in o) (o as unknown as { editable: boolean }).editable = !locked;
  // ล็อกแล้วยังเลือกได้ (เพื่อปลดล็อก) แต่ขยับไม่ได้
  o.hoverCursor = locked ? 'not-allowed' : null;
}

export function buildImageFilters(adjust?: ImageAdjust) {
  const list: InstanceType<(typeof filters)['BaseFilter']>[] = [];
  if (!adjust) return list;
  if (adjust.brightness) list.push(new filters.Brightness({ brightness: adjust.brightness }));
  if (adjust.contrast) list.push(new filters.Contrast({ contrast: adjust.contrast }));
  if (adjust.saturation) list.push(new filters.Saturation({ saturation: adjust.saturation }));
  if (adjust.blur) list.push(new filters.Blur({ blur: adjust.blur }));
  if (adjust.grayscale) list.push(new filters.Grayscale());
  return list;
}

/** ตั้ง clipPath ตาม mask/มุมโค้ง (พิกัดในระบบของวัตถุ) */
export function applyImageMask(img: FabricImage, mask: ImageLayer['mask'], cornerRadiusMm: number): void {
  const w = img.width;
  const h = img.height;
  if (mask === 'circle' || mask === 'ellipse') {
    const r = mask === 'circle' ? Math.min(w, h) / 2 : 0;
    img.clipPath = new Ellipse({ rx: r || w / 2, ry: r || h / 2, originX: 'center', originY: 'center', left: 0, top: 0 });
  } else if (cornerRadiusMm > 0) {
    const rx = cornerRadiusMm / (img.scaleX || 1);
    const ry = cornerRadiusMm / (img.scaleY || 1);
    img.clipPath = new Rect({ width: w, height: h, rx, ry, originX: 'center', originY: 'center', left: 0, top: 0 });
  } else {
    img.clipPath = undefined;
  }
  img.dirty = true;
}

export async function layerToObject(l: Layer, resolve: AssetResolver): Promise<FabricObject> {
  let o: FabricObject;
  switch (l.type) {
    case 'text': {
      await fonts.ensure(l.fontFamily, l.fontWeight);
      const t = new NattaText(l.text, {
        ...commonProps(l),
        fontFamily: l.fontFamily,
        fontSize: ptToMm(l.fontSize),
        fontWeight: l.fontWeight,
        fontStyle: l.fontStyle,
        fill: toFabricFill(l.fill) ?? '#000000',
        textAlign: l.textAlign,
        lineHeight: l.lineHeight,
        charSpacing: l.charSpacing,
        underline: l.underline,
        strokes: l.strokes,
        curve: l.curve,
      });
      t.setControlsVisibility(TEXT_CONTROLS);
      // IText กว้างเท่าตัวข้อความจริง: ข้อความชิดซ้าย/ขวาต้องยึดขอบซ้าย/ขวาของกรอบ (ไม่ใช่กึ่งกลาง)
      if (!l.rotation && l.textAlign !== 'center' && t.width > 0 && Math.abs(t.width - l.width) > 0.5) {
        t.set({ left: l.textAlign === 'left' ? l.x + t.width / 2 : l.x + l.width - t.width / 2 });
      }
      o = t;
      break;
    }
    case 'image': {
      const url = await resolve(l.src);
      const img = await FabricImage.fromURL(url, { crossOrigin: 'anonymous' });
      const crop = l.crop ?? { x: 0, y: 0, width: img.width, height: img.height };
      img.set({ cropX: crop.x, cropY: crop.y, width: crop.width, height: crop.height });
      img.set({ ...commonProps(l), scaleX: l.width / crop.width, scaleY: l.height / crop.height });
      if (l.adjust) {
        img.filters = buildImageFilters(l.adjust);
        img.applyFilters();
      }
      applyImageMask(img, l.mask, l.cornerRadius);
      o = img;
      break;
    }
    case 'shape':
      o = shapeToObject(l);
      break;
    case 'group': {
      const children = await Promise.all(l.children.map((c) => layerToObject(c, resolve)));
      const g = new Group(children, { opacity: l.opacity, visible: l.visible, shadow: toShadow(l.shadow), subTargetCheck: false, interactive: false });
      o = g;
      break;
    }
  }
  setMeta(o, metaFromLayer(l));
  applyLock(o, l.locked);
  return o;
}

function shapeToObject(l: ShapeLayer): FabricObject {
  const base = {
    ...commonProps(l),
    fill: toFabricFill(l.fill) ?? '',
    stroke: l.stroke ?? undefined,
    strokeWidth: l.stroke ? l.strokeWidth : 0,
    strokeDashArray: l.strokeDash ?? undefined,
    strokeUniform: true,
  };
  switch (l.shape) {
    case 'rect':
      return new Rect({ ...base, width: l.width, height: l.height, rx: l.cornerRadius, ry: l.cornerRadius });
    case 'ellipse':
      return new Ellipse({ ...base, rx: l.width / 2, ry: l.height / 2 });
    case 'triangle':
      return new Triangle({ ...base, width: l.width, height: l.height });
    case 'line': {
      const line = new Line([-l.width / 2, 0, l.width / 2, 0], {
        ...base,
        stroke: l.stroke ?? (typeof l.fill === 'string' ? l.fill : '#102A43'),
        strokeWidth: Math.max(0.1, l.strokeWidth || l.height),
        fill: '',
      });
      return line;
    }
    case 'polygon': {
      const pts = l.points?.length ? l.points : [{ x: 0, y: 0 }, { x: l.width, y: 0 }, { x: l.width / 2, y: l.height }];
      return new Polygon(pts, { ...base });
    }
    case 'path': {
      const p = new Path(l.path ?? `M 0 0 L ${l.width} 0 L ${l.width} ${l.height} Z`, { ...base });
      p.set({ scaleX: l.width / (p.width || 1), scaleY: l.height / (p.height || 1) });
      return p;
    }
  }
}

function metaFromLayer(l: Layer): NattaMeta {
  const m: NattaMeta = { id: l.id, name: l.name, role: l.role, type: l.type, locked: l.locked };
  if (l.type === 'image') {
    Object.assign(m, {
      src: l.src,
      naturalWidth: l.naturalWidth,
      naturalHeight: l.naturalHeight,
      crop: l.crop,
      adjust: l.adjust,
      preserveOriginal: l.preserveOriginal,
      mask: l.mask,
      cornerRadius: l.cornerRadius,
    });
  }
  if (l.type === 'shape') Object.assign(m, { shape: l.shape, strokeDash: l.strokeDash, cornerRadius: l.cornerRadius });
  return m;
}

// --------------------------------------------------------------------------
// Fabric → Layer
// --------------------------------------------------------------------------

/** ตำแหน่ง/ขนาดจริงของวัตถุในพิกัดเอกสาร (รองรับวัตถุในกลุ่ม) */
function worldBox(o: FabricObject) {
  const d = util.qrDecompose(o.calcTransformMatrix());
  return { cx: d.translateX, cy: d.translateY, angle: d.angle, scaleX: Math.abs(d.scaleX), scaleY: Math.abs(d.scaleY) };
}

const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

export function objectToLayer(o: FabricObject): Layer | null {
  const m = getMeta(o);
  if (!m) return null;
  const wb = worldBox(o);
  const w = Math.max(0.01, o.width * wb.scaleX);
  const h = Math.max(0.01, o.height * wb.scaleY);
  const base = {
    id: m.id,
    name: m.name,
    role: m.role,
    x: round(wb.cx - w / 2),
    y: round(wb.cy - h / 2),
    width: round(w),
    height: round(h),
    rotation: round(wb.angle, 2),
    opacity: o.opacity,
    locked: m.locked,
    visible: o.visible,
    flipX: !!o.flipX,
    flipY: !!o.flipY,
  };

  if (o instanceof NattaText) {
    const s = wb.scaleY;
    const layer: TextLayer = {
      ...base,
      type: 'text',
      text: o.text,
      fontFamily: o.fontFamily,
      fontSize: round(mmToPt(o.fontSize * s), 2),
      fontWeight: typeof o.fontWeight === 'number' ? o.fontWeight : o.fontWeight === 'bold' ? 700 : Number(o.fontWeight) || 400,
      fontStyle: o.fontStyle === 'italic' ? 'italic' : 'normal',
      fill: fromFabricFill(o.fill) ?? '#000000',
      textAlign: (['left', 'center', 'right'].includes(o.textAlign) ? o.textAlign : 'center') as TextLayer['textAlign'],
      lineHeight: o.lineHeight,
      charSpacing: o.charSpacing,
      underline: !!o.underline,
      strokes: (o.strokes ?? []).map((st) => ({ color: st.color, width: round(st.width * s) })),
      curve: o.curve ?? 0,
      shadow: fromShadow(o.shadow, s),
    };
    return layer;
  }
  if (o instanceof FabricImage) {
    const layer: ImageLayer = {
      ...base,
      type: 'image',
      src: m.src!,
      naturalWidth: m.naturalWidth ?? o.getOriginalSize().width,
      naturalHeight: m.naturalHeight ?? o.getOriginalSize().height,
      crop:
        o.cropX || o.cropY || o.width !== (m.naturalWidth ?? o.width) || o.height !== (m.naturalHeight ?? o.height)
          ? { x: round(o.cropX, 2), y: round(o.cropY, 2), width: round(o.width, 2), height: round(o.height, 2) }
          : null,
      adjust: m.adjust,
      preserveOriginal: !!m.preserveOriginal,
      cornerRadius: m.cornerRadius ?? 0,
      mask: m.mask ?? 'none',
      shadow: fromShadow(o.shadow, wb.scaleX),
    };
    return layer;
  }
  if (o instanceof Group) {
    const children = o.getObjects().map(objectToLayer).filter((c): c is Layer => !!c);
    const layer: GroupLayer = { ...base, rotation: 0, type: 'group', children, shadow: fromShadow(o.shadow) };
    // กลุ่มเก็บลูกเป็นพิกัดจริง กรอบกลุ่ม = ขอบเขตรวม
    const bb = o.getBoundingRect();
    if (!o.group) Object.assign(layer, { x: round(bb.left), y: round(bb.top), width: round(Math.max(0.01, bb.width)), height: round(Math.max(0.01, bb.height)) });
    return layer;
  }
  // shapes
  const stroke = o.stroke ? toHex(String(o.stroke)) : null;
  const shapeBase = {
    ...base,
    type: 'shape' as const,
    shape: m.shape ?? 'rect',
    fill: fromFabricFill(o.fill),
    stroke: o.strokeWidth ? stroke : null,
    strokeWidth: round(o.strokeWidth ?? 0),
    strokeDash: (o.strokeDashArray as number[] | null) ?? null,
    cornerRadius: o instanceof Rect ? round((o.rx ?? 0) * Math.min(wb.scaleX, wb.scaleY)) : 0,
    shadow: fromShadow(o.shadow),
  };
  if (o instanceof Line) {
    return { ...shapeBase, shape: 'line', height: round(Math.max(0.1, o.strokeWidth)), fill: null, stroke, strokeWidth: round(o.strokeWidth) } satisfies ShapeLayer;
  }
  if (o instanceof Polygon) {
    const pts = o.points.map((p) => ({ x: round((p.x - o.pathOffset.x + o.width / 2) * wb.scaleX), y: round((p.y - o.pathOffset.y + o.height / 2) * wb.scaleY) }));
    return { ...shapeBase, shape: 'polygon', points: pts } satisfies ShapeLayer;
  }
  if (o instanceof Path) {
    const d = util.joinPath(o.path);
    return { ...shapeBase, shape: 'path', path: d } satisfies ShapeLayer;
  }
  return shapeBase satisfies ShapeLayer;
}
