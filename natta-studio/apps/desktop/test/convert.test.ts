import { describe, expect, it, vi } from 'vitest';
import type { ShapeLayer, TextLayer } from '@natta/shared';
import { fonts } from '../src/editor/fonts';
import { layerToObject, objectToLayer, applyLock, toFabricFill, fromFabricFill, toHex } from '../src/editor/convert';

// jsdom ไม่มี FontFace API — การโหลดไฟล์ฟอนต์ทดสอบแยกในเบราว์เซอร์จริง (e2e)
vi.spyOn(fonts, 'ensure').mockResolvedValue(undefined as never);

const base = { locked: false, visible: true, flipX: false, flipY: false, opacity: 1, shadow: null };
const noAsset = async () => {
  throw new Error('no assets in this test');
};

describe('document layer <-> Fabric object conversion', () => {
  it('round-trips a rotated shape with gradient fill', async () => {
    const shape: ShapeLayer = {
      ...base, id: 's1', name: 'กรอบ', role: 'graphic', type: 'shape', shape: 'rect',
      x: 100, y: 50, width: 300, height: 120, rotation: 30,
      fill: { type: 'linear', angle: 45, stops: [{ offset: 0, color: '#102A43' }, { offset: 1, color: '#3F82C4' }] },
      stroke: '#FFFFFF', strokeWidth: 2, strokeDash: null, cornerRadius: 8,
    };
    const o = await layerToObject(shape, noAsset);
    const back = objectToLayer(o) as ShapeLayer;
    expect(back.type).toBe('shape');
    expect(back.id).toBe('s1');
    expect(back.x).toBeCloseTo(100, 1);
    expect(back.y).toBeCloseTo(50, 1);
    expect(back.width).toBeCloseTo(300, 1);
    expect(back.height).toBeCloseTo(120, 1);
    expect(back.rotation).toBeCloseTo(30, 1);
    expect(back.fill).toEqual(shape.fill);
    expect(back.cornerRadius).toBeCloseTo(8, 3);
  });

  it('anchors left/right aligned single-line text to the box edge', async () => {
    const mk = (textAlign: TextLayer['textAlign']): TextLayer => ({
      ...base, id: `a-${textAlign}`, name: '', role: 'text', type: 'text', text: 'กาแฟ', x: 100, y: 20, width: 400, height: 20, rotation: 0,
      fontFamily: 'Sarabun', fontSize: 30, fontWeight: 400, fontStyle: 'normal', fill: '#000000', textAlign, lineHeight: 1.25, charSpacing: 0,
      underline: false, strokes: [], curve: 0,
    });
    const left = objectToLayer(await layerToObject(mk('left'), noAsset)) as TextLayer;
    const right = objectToLayer(await layerToObject(mk('right'), noAsset)) as TextLayer;
    const center = objectToLayer(await layerToObject(mk('center'), noAsset)) as TextLayer;
    expect(left.width).toBeLessThan(400);
    expect(left.x).toBeCloseTo(100, 1);
    expect(right.x + right.width).toBeCloseTo(500, 1);
    expect(center.x + center.width / 2).toBeCloseTo(300, 1);
  });

  it('round-trips Thai text exactly, with font size in pt and multiple stroke layers', async () => {
    const text: TextLayer = {
      ...base, id: 't1', name: '', role: 'text', type: 'text',
      text: 'ขอแสดงความยินดี\nกับบัณฑิตใหม่ ปี ๒๕๖๙', x: 10, y: 20, width: 500, height: 80, rotation: 0,
      fontFamily: 'Kanit', fontSize: 48, fontWeight: 700, fontStyle: 'normal', fill: '#FFFFFF',
      textAlign: 'center', lineHeight: 1.3, charSpacing: 20, underline: false,
      strokes: [{ color: '#102A43', width: 3 }, { color: '#FFFFFF', width: 6 }], curve: 0,
    };
    const o = await layerToObject(text, noAsset);
    const back = objectToLayer(o) as TextLayer;
    expect(back.text).toBe(text.text);
    expect(back.fontFamily).toBe('Kanit');
    expect(back.fontWeight).toBe(700);
    expect(back.fontSize).toBeCloseTo(48, 2);
    expect(back.strokes).toEqual(text.strokes);
    expect(back.charSpacing).toBe(20);
  });

  it('locks objects: not movable, not editable', async () => {
    const o = await layerToObject({ ...base, id: 'x', name: 'x', role: 'text', type: 'text', text: 'ทดสอบ', x: 0, y: 0, width: 100, height: 20, rotation: 0, fontFamily: 'Sarabun', fontSize: 20, fontWeight: 400, fontStyle: 'normal', fill: '#000000', textAlign: 'left', lineHeight: 1.2, charSpacing: 0, underline: false, strokes: [], curve: 0 }, noAsset);
    applyLock(o, true);
    expect(o.lockMovementX && o.lockMovementY && !o.hasControls).toBe(true);
    expect((o as unknown as { editable: boolean }).editable).toBe(false);
    applyLock(o, false);
    expect((o as unknown as { editable: boolean }).editable).toBe(true);
  });

  it('converts fills and colours', () => {
    expect(toHex('rgb(63,130,196)')).toBe('#3F82C4');
    expect(fromFabricFill(toFabricFill('#102a43'))).toBe('#102A43');
    const radial = { type: 'radial' as const, angle: 90, stops: [{ offset: 0, color: '#FFFFFF' }, { offset: 1, color: '#000000' }] };
    expect(fromFabricFill(toFabricFill(radial))).toEqual(radial);
  });
});
