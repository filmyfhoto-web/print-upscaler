import { describe, expect, it } from 'vitest';
import { ID_PHOTO_PAPERS, ID_PHOTO_SIZES, autoIdCrop, buildIdPhotoSheet, computeSheetLayout, defaultIdCrop, idPhotoDpi, fitIdCrop } from '../src';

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

describe('autoIdCrop', () => {
  // หน้ากากรูปคนสังเคราะห์: ศีรษะวงรี + ไหล่
  const W = 200, H = 300;
  const mask = new Uint8Array(W * H);
  const headCx = 120, headTop = 60, headRx = 30, headRy = 40;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const inHead = ((x - headCx) / headRx) ** 2 + ((y - (headTop + headRy)) / headRy) ** 2 <= 1;
      const inNeck = y >= headTop + 2 * headRy - 5 && y < headTop + 2 * headRy + 15 && Math.abs(x - headCx) < 14;
      const inBody = y >= headTop + 2 * headRy + 15 && Math.abs(x - headCx) < 20 + (y - (headTop + 2 * headRy + 15)) * 1.5;
      if (inHead || inNeck || inBody) mask[y * W + x] = 255;
    }
  it('centers on the head and puts the crown near the top', () => {
    const c = autoIdCrop(mask, W, H, 2000, 3000, 25 / 30)!;
    expect(c).not.toBeNull();
    expect(c.width / c.height).toBeCloseTo(25 / 30, 6);
    const cx = c.x + c.width / 2;
    expect(Math.abs(cx - headCx * 10)).toBeLessThan(40); // กึ่งกลางศีรษะ (ภาพจริงใหญ่ 10 เท่า)
    const crownInCrop = (headTop * 10 - c.y) / c.height;
    expect(crownInCrop).toBeGreaterThan(0.05);
    expect(crownInCrop).toBeLessThan(0.15);
    const headInCrop = (2 * headRy * 10) / c.height;
    expect(headInCrop).toBeGreaterThan(0.55);
    expect(headInCrop).toBeLessThan(0.85);
  });
  it('returns null for an empty mask', () => {
    expect(autoIdCrop(new Uint8Array(W * H), W, H, 2000, 3000, 25 / 30)).toBeNull();
  });
});
