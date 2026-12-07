import { describe, expect, it } from 'vitest';
import { buildImpositionSheet, computeImposition, sheetsNeeded, type ImpositionOptions } from '../src';

const card: ImpositionOptions = { itemWidthMm: 90, itemHeightMm: 55, bleedMm: 3, sheetWidthMm: 320, sheetHeightMm: 450, marginMm: 5, gapMm: 6, rotate: 'auto' };

describe('imposition layout', () => {
  it('fits business cards on SRA3 and picks the orientation with the most items', () => {
    const L = computeImposition(card);
    // ลองทั้ง 4 แบบ: 90×55 บน 320×450 → 3×7=21, หมุนงาน 55×90 → 5×4=20, กระดาษแนวนอน 450×320 → 4×5=20, หมุนงาน → 7×3=21
    expect(L.count).toBe(21);
    expect(L.rotated).toBe(false);
    expect([L.sheetWidthMm, L.sheetHeightMm]).toEqual([320, 450]);
    // กลุ่มงานรวมระยะตัดตกอยู่ในขอบกระดาษ และอยู่กึ่งกลาง
    const minX = Math.min(...L.cells.map((c) => c.x)) - 3;
    const maxX = Math.max(...L.cells.map((c) => c.x)) + 90 + 3;
    expect(minX).toBeGreaterThanOrEqual(5 - 1e-9);
    expect(maxX).toBeLessThanOrEqual(320 - 5 + 1e-9);
    expect(minX).toBeCloseTo(320 - maxX);
    expect(L.innerBleedMm).toBe(3);
  });

  it('rotates items when that fits more', () => {
    // ชิ้น 100×140 บน A4 แนวตั้ง: ไม่หมุน 2×2=4 (ขอบ 0 ห่าง 0)? 210/100=2, 297/140=2 → 4 ; หมุน 140×100: 1×2 = 2 → ไม่หมุน
    const a = computeImposition({ ...card, itemWidthMm: 100, itemHeightMm: 140, bleedMm: 0, marginMm: 0, gapMm: 0, sheetWidthMm: 210, sheetHeightMm: 297 });
    expect(a.count).toBe(4);
    // ชิ้น 140×100: ไม่หมุนบนแนวตั้ง 1×2=2, หมุน (100×140) 2×2=4 หรือกระดาษแนวนอน 2×2=4 → 4 ชิ้น
    const b = computeImposition({ ...card, itemWidthMm: 140, itemHeightMm: 100, bleedMm: 0, marginMm: 0, gapMm: 0, sheetWidthMm: 210, sheetHeightMm: 297, lockSheetOrientation: true });
    expect(b.count).toBe(4);
    expect(b.rotated).toBe(true);
    expect([b.itemWidthMm, b.itemHeightMm]).toEqual([100, 140]);
    const c = computeImposition({ ...card, itemWidthMm: 140, itemHeightMm: 100, bleedMm: 0, marginMm: 0, gapMm: 0, sheetWidthMm: 210, sheetHeightMm: 297, lockSheetOrientation: true, rotate: 'none' });
    expect(c.count).toBe(2);
  });

  it('butt-cut (gap 0) keeps outer bleed only, and honours max count', () => {
    const L = computeImposition({ ...card, gapMm: 0, maxCount: 8 });
    expect(L.count).toBe(8);
    expect(L.innerBleedMm).toBe(0);
    expect(L.cells[1]!.x - L.cells[0]!.x).toBeCloseTo(L.itemWidthMm);
  });

  it('returns 0 when the item does not fit and computes sheets needed', () => {
    expect(computeImposition({ ...card, itemWidthMm: 400, itemHeightMm: 500 }).count).toBe(0);
    expect(sheetsNeeded(500, 21)).toBe(24);
    expect(sheetsNeeded(0, 21)).toBe(0);
    expect(() => computeImposition({ ...card, gapMm: -1 })).toThrow();
  });
});

describe('imposition sheet document', () => {
  it('crops inner bleed so items never overlap, adds crop marks outside the bleed', () => {
    const L = computeImposition({ ...card, gapMm: 2, maxCount: 6 }); // ห่าง 2 → ตัดตกด้านใน 1 มม.
    const px = 10; // 10 พิกเซล/มม.
    const doc = buildImpositionSheet({ name: 'นามบัตร', layout: L, bleedMm: 3, src: 'asset:a1', naturalWidth: 96 * px, naturalHeight: 61 * px, marks: 'ticks' });
    const imgs = doc.layers.filter((l) => l.type === 'image');
    expect(imgs).toHaveLength(6);
    // ไม่มีภาพใดทับกัน
    for (let i = 0; i < imgs.length; i++)
      for (let j = i + 1; j < imgs.length; j++) {
        const a = imgs[i]!;
        const b = imgs[j]!;
        const overlap = a.x < b.x + b.width - 1e-6 && b.x < a.x + a.width - 1e-6 && a.y < b.y + b.height - 1e-6 && b.y < a.y + a.height - 1e-6;
        expect(overlap).toBe(false);
      }
    // ชิ้นแรก (มุมซ้ายบน): ซ้าย/บนตัดตกเต็ม 3, ขวา/ล่าง 1
    const first = imgs[0]!;
    if (first.type !== 'image') throw new Error();
    expect(first.x).toBeCloseTo(L.cells[0]!.x - 3);
    expect(first.width).toBeCloseTo(90 + 3 + 1);
    expect(first.crop).toEqual({ x: 0, y: 0, width: 94 * px, height: 59 * px });
    // สัดส่วนครอปตรงกับขนาดบนงาน (ภาพไม่ยืด)
    expect(first.crop!.width / first.crop!.height).toBeCloseTo(first.width / first.height);
    const marks = doc.layers.filter((l) => l.name === 'เส้นตัด');
    expect(marks.length).toBeGreaterThan(0);
    // เส้นตัดอยู่นอกระยะตัดตกทั้งหมด
    const top = Math.min(...L.cells.map((c) => c.y)) - 3;
    for (const m of marks) if (m.width < 1) expect(m.y + m.height <= top + 1e-6 || m.y >= Math.max(...L.cells.map((c) => c.y)) + 55 + 3 - 1e-6).toBe(true);
    expect(doc.size.widthMm).toBe(320);
    expect(doc.bleedMm).toBe(0);
  });

  it('outline marks draw one rectangle per item', () => {
    const L = computeImposition({ ...card, maxCount: 4 });
    const doc = buildImpositionSheet({ name: 'x', layout: L, bleedMm: 3, src: 'asset:a1', naturalWidth: 960, naturalHeight: 610, marks: 'outline' });
    expect(doc.layers.filter((l) => l.type === 'shape')).toHaveLength(4);
    expect(() => buildImpositionSheet({ name: 'x', layout: { ...L, count: 0, cells: [] }, bleedMm: 3, src: 'asset:a1', naturalWidth: 1, naturalHeight: 1, marks: 'none' })).toThrow();
  });
});
