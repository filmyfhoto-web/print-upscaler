import { describe, expect, it } from 'vitest';
import {
  computeImposition,
  createEmptyDocument,
  buildImpositionSheet,
  cutBounds,
  cutPathsFromDocument,
  hasCutLayers,
  isCutLayer,
  layerCutPath,
  parseSvgPath,
  rotateCutPath90,
  stripCutLayers,
  type ShapeLayer,
} from '../src';

const cutLayer = (over: Partial<ShapeLayer> = {}): ShapeLayer =>
  ({
    id: 'c1',
    name: 'CutContour (เส้นไดคัท)',
    type: 'shape',
    shape: 'path',
    path: 'M 0 0 L 10 0 L 10 20 L 0 20 Z',
    x: 100,
    y: 50,
    width: 10,
    height: 20,
    rotation: 0,
    opacity: 1,
    locked: false,
    visible: true,
    flipX: false,
    flipY: false,
    shadow: null,
    role: 'graphic',
    fill: null,
    stroke: '#EC008C',
    strokeWidth: 0.25,
    strokeDash: null,
    cornerRadius: 0,
    ...over,
  }) as ShapeLayer;

describe('เส้นไดคัท CutContour', () => {
  it('อ่าน path ได้ทั้งคำสั่งสัมพัทธ์ H/V/Q และแปลงเป็น M/L/C/Z', () => {
    const p = parseSvgPath('m 1 1 h 4 v 4 q 0 2 -2 2 l -2 0 z M 10 10 L 12 10');
    expect(p.map((s) => s.op).join('')).toBe('MLLCLZML');
    expect(p[1]).toEqual({ op: 'L', p: [5, 1] });
    expect(p[2]).toEqual({ op: 'L', p: [5, 5] });
    expect(p[3]!.p.slice(4)).toEqual([3, 7]);
    expect(p[4]).toEqual({ op: 'L', p: [1, 7] });
    expect(() => parseSvgPath('M 0 0 A 1 1 0 0 1 2 2')).toThrow();
  });

  it('วางเส้นตามกรอบเลเยอร์ (ยืด/พลิก/หมุน) แบบเดียวกับที่เห็นบนจอ', () => {
    const p = layerCutPath(cutLayer())!;
    expect(cutBounds([p])).toEqual({ x: 100, y: 50, width: 10, height: 20 });
    // path ในหน่วยใดก็ได้ ถูกยืดให้เต็มกรอบ
    const scaled = layerCutPath(cutLayer({ path: 'M 0 0 L 1 0 L 1 2 L 0 2 Z' }))!;
    expect(cutBounds([scaled])).toEqual({ x: 100, y: 50, width: 10, height: 20 });
    // หมุน 90° รอบกึ่งกลาง (105, 60): กรอบกลายเป็น 20×10
    const r = cutBounds([layerCutPath(cutLayer({ rotation: 90 }))!])!;
    expect(r.width).toBeCloseTo(20, 6);
    expect(r.height).toBeCloseTo(10, 6);
    expect(r.x + r.width / 2).toBeCloseTo(105, 6);
    // พลิกซ้ายขวา: จุดแรก (มุมซ้ายบน) ไปอยู่ขวาบน
    const f = layerCutPath(cutLayer({ flipX: true }))!;
    expect(f[0]!.p).toEqual([110, 50]);
  });

  it('หาเส้นไดคัทในงาน และตัดออกจากภาพที่จะพิมพ์', () => {
    const doc = createEmptyDocument('สติกเกอร์', 200, 200, 300, 2);
    const other = { ...cutLayer({ id: 'x', name: 'กรอบ' }) };
    doc.layers = [other, cutLayer(), cutLayer({ id: 'hidden', visible: false })];
    expect(isCutLayer(doc.layers[1]!)).toBe(true);
    expect(isCutLayer(other)).toBe(false);
    expect(hasCutLayers(doc)).toBe(true);
    expect(cutPathsFromDocument(doc)).toHaveLength(1);
    const printable = stripCutLayers(doc);
    expect(printable.layers.map((l) => l.id)).toEqual(['x']);
    expect(hasCutLayers(printable)).toBe(false);
  });

  it('หมุนเส้น 90° ตามเข็มนาฬิกาเหมือนการหมุนภาพชิ้นงาน', () => {
    // ชิ้นงาน 30×20: มุมซ้ายบน → ขวาบน, มุมซ้ายล่าง (0,20) → ซ้ายบน
    const r = rotateCutPath90([{ op: 'M', p: [0, 0] }, { op: 'L', p: [0, 20] }], 20);
    expect(r[0]!.p).toEqual([20, 0]);
    expect(r[1]!.p).toEqual([0, 0]);
  });

  it('แผ่นจัดหน้าพิมพ์ได้เส้นไดคัทครบทุกชิ้น ตรงตำแหน่งแต่ละชิ้น', () => {
    const layout = computeImposition({ itemWidthMm: 50, itemHeightMm: 50, sheetWidthMm: 330, sheetHeightMm: 483, marginMm: 5, gapMm: 4, bleedMm: 2, rotate: 'none' });
    const circle = parseSvgPath('M 5 25 C 5 14 14 5 25 5 C 36 5 45 14 45 25 C 45 36 36 45 25 45 C 14 45 5 36 5 25 Z');
    const sheet = buildImpositionSheet({ name: 'แผ่น', layout, bleedMm: 2, src: 'asset:x', naturalWidth: 640, naturalHeight: 640, marks: 'ticks', cutPaths: [circle] });
    const cuts = sheet.layers.filter(isCutLayer);
    expect(cuts).toHaveLength(layout.count);
    const all = cutPathsFromDocument(sheet);
    const first = cutBounds([all[0]!])!;
    const c0 = layout.cells[0]!;
    expect(first.x).toBeCloseTo(c0.x + 5, 3);
    expect(first.y).toBeCloseTo(c0.y + 5, 3);
    expect(first.width).toBeCloseTo(40, 3);
  });
});
