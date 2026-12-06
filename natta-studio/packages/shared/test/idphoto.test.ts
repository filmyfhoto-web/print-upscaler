import { describe, expect, it } from 'vitest';
import { ID_PHOTO_PAPERS, ID_PHOTO_SIZES, buildIdPhotoSheet, computeSheetLayout, defaultIdCrop, idPhotoDpi, fitIdCrop } from '../src';

const paper4x6 = ID_PHOTO_PAPERS.find((p) => p.id === '4x6')!;

describe('id photo crop', () => {
  it('default crop is the largest centered rect with the photo aspect', () => {
    const c = defaultIdCrop(3000, 4000, 25 / 30);
    expect(c.width / c.height).toBeCloseTo(25 / 30, 6);
    expect(c.width).toBeCloseTo(3000);
    expect(c.y).toBeCloseTo((4000 - 3600) / 2);
  });
  it('fitIdCrop keeps aspect and stays inside the image', () => {
    const c = fitIdCrop(1000, 800, 0.75, 990, 5, 0.5);
    expect(c.width / c.height).toBeCloseTo(0.75, 6);
    expect(c.x + c.width).toBeLessThanOrEqual(1000 + 1e-9);
    expect(c.y).toBe(0);
    expect(idPhotoDpi(295, 25)).toBe(300);
  });
});

describe('sheet layout', () => {
  it('fits 1-inch photos on 4x6 paper, centered, no overlap', () => {
    const l = computeSheetLayout(25, 30, paper4x6.widthMm, paper4x6.heightMm, { marginMm: 4, gapMm: 2 });
    expect(l.cols).toBe(3);
    expect(l.rows).toBe(4);
    expect(l.count).toBe(12);
    const last = l.cells[l.count - 1]!;
    expect(l.cells[0]!.x).toBeCloseTo(l.paperWidthMm - (last.x + 25), 6); // กึ่งกลาง
    expect(last.y + 30).toBeLessThanOrEqual(l.paperHeightMm - 4 + 1e-9);
  });
  it('picks landscape when it fits more and respects maxCount', () => {
    const l = computeSheetLayout(51, 51, 101.6, 152.4, { marginMm: 2, gapMm: 2 });
    expect(l.count).toBe(2);
    const capped = computeSheetLayout(25, 30, 101.6, 152.4, { maxCount: 4 });
    expect(capped.count).toBe(4);
    expect(capped.cols * capped.rows).toBeGreaterThanOrEqual(4);
    expect(computeSheetLayout(200, 200, 101.6, 152.4).count).toBe(0);
  });
});

describe('buildIdPhotoSheet', () => {
  const base = { name: 'test', src: 'asset:a1', naturalWidth: 3000, naturalHeight: 4000, crop: defaultIdCrop(3000, 4000, 25 / 30), photoWidthMm: 25, photoHeightMm: 30 };
  it('creates cropped photo layers with background rects and cut ticks', () => {
    const { doc, layout } = buildIdPhotoSheet({ ...base, paper: paper4x6, background: '#FFFFFF', cutMarks: 'ticks' });
    const photos = doc.layers.filter((l) => l.type === 'image');
    expect(photos).toHaveLength(layout.count);
    expect(photos.every((p) => p.type === 'image' && p.preserveOriginal && p.crop?.width === base.crop.width)).toBe(true);
    expect(doc.layers.filter((l) => l.role === 'background')).toHaveLength(layout.count);
    const ticks = doc.layers.filter((l) => l.name === 'เส้นตัด');
    expect(ticks.length).toBeGreaterThan(0);
    for (const t of ticks) {
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeGreaterThanOrEqual(0);
      expect(t.x + t.width).toBeLessThanOrEqual(doc.size.widthMm + 1e-6);
      expect(t.y + t.height).toBeLessThanOrEqual(doc.size.heightMm + 1e-6);
    }
    expect(doc.size.dpi).toBe(300);
    expect(doc.bleedMm).toBe(0);
  });
  it('single photo document matches the photo size; original background adds no rects', () => {
    const { doc } = buildIdPhotoSheet({ ...base, paper: null, background: null });
    expect(doc.size.widthMm).toBe(25);
    expect(doc.size.heightMm).toBe(30);
    expect(doc.layers).toHaveLength(1);
  });
  it('every preset fits at least one photo on A4', () => {
    for (const s of ID_PHOTO_SIZES) expect(computeSheetLayout(s.widthMm, s.heightMm, 210, 297).count).toBeGreaterThan(1);
  });
});
