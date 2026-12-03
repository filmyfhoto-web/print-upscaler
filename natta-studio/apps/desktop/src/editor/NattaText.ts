import { IText, Path, classRegistry, type TOptions, type ITextProps } from 'fabric';
import type { TextStroke } from '@natta/shared';

/**
 * ข้อความของ NATTA
 * - เส้นขอบหลายชั้น (strokes) วาดจากชั้นหนาสุดไปบางสุด แล้วเติมสีทับ
 * - ความโค้ง (curve) สร้างเส้นทางวงโค้งให้ข้อความวิ่งตาม
 * - ภาษาไทย: Fabric แยกอักขระด้วย Intl.Segmenter (grapheme) จึงไม่แยกสระ/วรรณยุกต์ออกจากพยัญชนะ
 *   และเมื่อไม่มี charSpacing/โค้ง จะวาดทั้งบรรทัดในครั้งเดียว ให้เบราว์เซอร์ shape อักษรไทยได้สมบูรณ์
 */
export interface NattaTextProps extends ITextProps {
  strokes: TextStroke[];
  curve: number;
  layerId: string;
  layerName: string;
  layerRole: string;
}

export class NattaText extends IText {
  static type = 'NattaText';
  declare strokes: TextStroke[];
  declare curve: number;

  constructor(text: string, options: Partial<TOptions<NattaTextProps>> = {}) {
    super(text, options);
    this.strokes = options.strokes ?? [];
    this.curve = options.curve ?? 0;
    this.applyStrokes();
    if (this.curve) this.applyCurve();
  }

  /** ตั้งค่า stroke/strokeWidth จากรายการเส้นขอบ (ใช้คำนวณขอบเขตวัตถุและแคช) */
  applyStrokes(): void {
    const s = this.strokes ?? [];
    if (!s.length) {
      this.set({ stroke: null, strokeWidth: 0 });
    } else {
      const widest = s.reduce((a, b) => (b.width > a.width ? b : a));
      this.set({ stroke: widest.color, strokeWidth: widest.width, paintFirst: 'stroke', strokeLineJoin: 'round', strokeLineCap: 'round' });
    }
    if (this.shadow) this.shadow.affectStroke = true;
    this.dirty = true;
  }

  setStrokes(strokes: TextStroke[]): void {
    this.strokes = strokes;
    this.applyStrokes();
  }

  /** ความกว้างของข้อความเมื่อไม่โค้ง (หน่วยเดียวกับ fontSize) */
  private straightWidth(): number {
    const saved = this.path;
    if (saved) this.set({ path: undefined });
    this.initDimensions();
    const w = this.width;
    if (saved) this.set({ path: saved });
    return w;
  }

  setCurve(curve: number): void {
    this.curve = Math.max(-100, Math.min(100, curve));
    this.applyCurve();
  }

  applyCurve(): void {
    if (!this.curve || this._textLines?.length > 1 || this.text.includes('\n')) {
      // ข้อความหลายบรรทัดไม่โค้ง
      this.set({ path: undefined });
      this.initDimensions();
      this.setCoords();
      return;
    }
    const L = Math.max(1, this.straightWidth());
    const theta = (Math.abs(this.curve) / 100) * (Math.PI * 5 / 3); // สูงสุด 300°
    const R = L / theta;
    const a = theta / 2;
    const x0 = -R * Math.sin(a);
    const x1 = R * Math.sin(a);
    const large = theta > Math.PI ? 1 : 0;
    let d: string;
    if (this.curve > 0) {
      // โค้งขึ้น (สะพาน) — ตัวอักษรอยู่ด้านนอกวงกลม
      const y = R * (1 - Math.cos(a));
      d = `M ${x0} ${y} A ${R} ${R} 0 ${large} 1 ${x1} ${y}`;
    } else {
      // โค้งลง (รอยยิ้ม)
      const y = -R * (1 - Math.cos(a));
      d = `M ${x0} ${y} A ${R} ${R} 0 ${large} 0 ${x1} ${y}`;
    }
    const path = new Path(d, { visible: false, fill: '', stroke: '' });
    this.set({ path, pathAlign: 'baseline', pathSide: 'left', pathStartOffset: 0 });
    this.initDimensions();
    this.setCoords();
    this.dirty = true;
  }

  _renderText(ctx: CanvasRenderingContext2D): void {
    const strokes = this.strokes ?? [];
    if (strokes.length <= 1) {
      super._renderText(ctx);
      return;
    }
    const saved = { stroke: this.stroke, strokeWidth: this.strokeWidth };
    const ordered = [...strokes].sort((a, b) => b.width - a.width);
    ordered.forEach((s, i) => {
      this.stroke = s.color;
      this.strokeWidth = s.width;
      this._renderTextStroke(ctx);
      // เงาเฉพาะเส้นขอบชั้นนอกสุด
      if (i === 0) this._removeShadow(ctx);
    });
    this.stroke = saved.stroke;
    this.strokeWidth = saved.strokeWidth;
    this._renderTextFill(ctx);
  }
}

classRegistry.setClass(NattaText, 'NattaText');
