import { describe, expect, it } from 'vitest';
import {
  toMm, fromMm, mmToPx, ptToMm, mmToPt,
  normalizeThai, findOrphanMarks, breakThaiLines, thaiGraphemes, diffExact,
  effectiveDpi, planTiles, documentPixelSize, preflight, hasBlockingIssues,
  aiVariantToDocument, AiLayoutResponseSchema, BUILTIN_TEMPLATES, TEMPLATE_CATEGORIES,
  parseDocument, createEmptyDocument, buildProjectFile, parseProjectFile, collectAssetRefs,
  type AiVariant, type ImageLayer,
} from '../src';

describe('units', () => {
  it('converts lengths', () => {
    expect(toMm(240, 'cm')).toBe(2400);
    expect(toMm(12, 'in')).toBeCloseTo(304.8);
    expect(fromMm(2400, 'cm')).toBe(240);
    expect(mmToPx(25.4, 300)).toBe(300);
    expect(mmToPx(2400, 100)).toBe(9449);
    expect(mmToPt(ptToMm(36))).toBeCloseTo(36);
    expect(toMm(300, 'px', 300)).toBeCloseTo(25.4);
  });
});

describe('thai', () => {
  it('normalizes nikhahit + sara aa into sara am', () => {
    expect(normalizeThai('น้ํา')).toBe('น้ำ');
  });
  it('reorders tone before upper vowel', () => {
    // ก + ่ + ี  → ก + ี + ่
    expect(normalizeThai('ก่ี')).toBe('กี่');
  });
  it('detects orphan marks', () => {
    expect(findOrphanMarks('สวัสดี')).toEqual([]);
    expect(findOrphanMarks('่สวัสดี')).toEqual([0]);
    expect(findOrphanMarks('ก่่')).toEqual([2]);
    expect(findOrphanMarks('น้ำ')).toEqual([]);
    expect(findOrphanMarks('ที่นี่')).toEqual([]);
  });
  it('keeps graphemes together', () => {
    expect(thaiGraphemes('กี่')).toHaveLength(1);
    expect(thaiGraphemes('ที่นี่')).toHaveLength(2);
  });
  it('breaks Thai lines on word boundaries without losing characters', () => {
    const src = 'ขอแสดงความยินดีกับผู้สำเร็จการศึกษาทุกท่าน';
    const out = breakThaiLines(src, 12);
    expect(out.replace(/\n/g, '')).toBe(src);
    expect(out.split('\n').length).toBeGreaterThan(1);
  });
  it('diffExact finds first difference', () => {
    expect(diffExact('สวัสดี', 'สวัสดี').equal).toBe(true);
    expect(diffExact('สวัสดี', 'สวสดี').firstDiffAt).toBe(2);
  });
});

describe('print', () => {
  it('computes effective dpi with crop', () => {
    const l = { naturalWidth: 3000, naturalHeight: 2000, crop: null, width: 254, height: 169.33 };
    expect(effectiveDpi(l)).toBeCloseTo(300, 0);
    expect(effectiveDpi({ ...l, crop: { x: 0, y: 0, width: 1500, height: 1000 } })).toBeCloseTo(150, 0);
  });
  it('plans tiles covering the whole image exactly', () => {
    const plan = planTiles(35433, 7087, 4096);
    expect(plan.cols).toBe(9);
    expect(plan.rows).toBe(2);
    const area = plan.tiles.reduce((s, t) => s + t.width * t.height, 0);
    expect(area).toBe(35433 * 7087);
  });
  it('document pixel size includes bleed', () => {
    const d = createEmptyDocument('t', 2400, 1200, 100, 5);
    expect(documentPixelSize(d, 100, true)).toEqual({ width: mmToPx(2410, 100), height: mmToPx(1210, 100) });
  });
  it('preflight flags low dpi image, missing font, missing required text, orphan marks', () => {
    const d = createEmptyDocument('t', 2400, 1200, 100);
    d.requiredTexts = ['ยินดีต้อนรับ'];
    d.layers.push({
      id: 'img', name: 'รูป', role: 'photo', type: 'image', src: 'asset:a', naturalWidth: 400, naturalHeight: 300,
      crop: null, x: 0, y: 0, width: 2000, height: 1500, rotation: 0, opacity: 1, locked: false, visible: true,
      flipX: false, flipY: false, preserveOriginal: true, cornerRadius: 0, mask: 'none',
    } as ImageLayer);
    d.layers.push(parseDocument({ size: d.size, layers: [{ id: 't1', type: 'text', text: '่ผิด', x: 100, y: 100, width: 500, height: 100, fontSize: 100, fontFamily: 'NoSuchFont' }] }).layers[0]!);
    const issues = preflight(d, { exportDpi: 100, availableFonts: ['Sarabun'] });
    const codes = issues.map((i) => i.code);
    expect(codes).toContain('img-dpi');
    expect(codes).toContain('font-missing');
    expect(codes).toContain('required-text');
    expect(codes).toContain('thai-orphan');
    expect(hasBlockingIssues(issues)).toBe(true);
  });
});

describe('ai layout conversion', () => {
  const variant: AiVariant = {
    title: 'แบบที่ 1',
    concept: 'ทดสอบ',
    background: { kind: 'gradient', colors: ['#102A43', '#3F82C4'], angle: 90, imagePrompt: null },
    elements: [
      { kind: 'text', name: 'หัวข้อ', xPct: 5, yPct: 10, wPct: 90, hPct: 20, rotation: 0, text: 'ยินดีต้อนรับ', fontFamily: 'Kanit', fontWeight: 700, fontSizePctOfHeight: 12, textAlign: 'center', color: '#FFFFFF', gradientColors: null, strokes: [{ color: '#000000', widthPctOfFont: 10 }], shadow: true, curve: 0, assetId: null, mask: null, shape: null, strokeColor: null, strokeWidthPct: null, cornerRadiusPct: null },
      // AI แก้ลำดับวรรณยุกต์ผิด → ต้องคืนข้อความต้นฉบับ
      { kind: 'text', name: 'รอง', xPct: 5, yPct: 40, wPct: 90, hPct: 10, rotation: 0, text: 'ท\u0E48\u0E35น\u0E48\u0E35', fontFamily: 'Sarabun', fontWeight: 400, fontSizePctOfHeight: 5, textAlign: 'center', color: '#FFFFFF', gradientColors: null, strokes: null, shadow: null, curve: null, assetId: null, mask: null, shape: null, strokeColor: null, strokeWidthPct: null, cornerRadiusPct: null },
      { kind: 'photo', name: 'รูป', xPct: 60, yPct: 50, wPct: 30, hPct: 40, rotation: 0, text: null, fontFamily: null, fontWeight: null, fontSizePctOfHeight: null, textAlign: null, color: null, gradientColors: null, strokes: null, shadow: null, curve: null, assetId: 'p1', mask: 'none', shape: null, strokeColor: null, strokeWidthPct: null, cornerRadiusPct: null },
      { kind: 'logo', name: 'โลโก้ปลอม', xPct: 0, yPct: 0, wPct: 10, hPct: 10, rotation: 0, text: null, fontFamily: null, fontWeight: null, fontSizePctOfHeight: null, textAlign: null, color: null, gradientColors: null, strokes: null, shadow: null, curve: null, assetId: 'nope', mask: null, shape: null, strokeColor: null, strokeWidthPct: null, cornerRadiusPct: null },
    ],
  };

  it('validates the schema', () => {
    expect(AiLayoutResponseSchema.safeParse({ variants: [variant] }).success).toBe(true);
  });

  it('converts to layered document, preserves customer text, skips unknown assets', () => {
    const { document, report } = aiVariantToDocument(variant, {
      name: 'test', widthMm: 2400, heightMm: 1200, dpi: 100,
      assets: [{ id: 'p1', kind: 'photo', width: 4000, height: 3000 }],
      requiredTexts: ['ยินดีต\u0E49อนรับ', 'ท\u0E35\u0E48น\u0E35\u0E48', 'โทร 0812345678'],
    });
    const texts = document.layers.filter((l) => l.type === 'text').map((l) => (l as { text: string }).text);
    expect(texts).toContain('ยินดีต้อนรับ');
    expect(texts).toContain('โทร 0812345678'); // เพิ่มให้เพราะ AI ลืม
    expect(texts).toContain('ท\u0E35\u0E48น\u0E35\u0E48');
    expect(report.restoredTexts).toBe(1);
    expect(report.warnings.some((w) => w.includes('nope'))).toBe(true);
    const photo = document.layers.find((l) => l.type === 'image') as ImageLayer;
    expect(photo.preserveOriginal).toBe(true);
    // สัดส่วนภาพจริง 4:3 ต้องคงอยู่
    expect(photo.width / photo.height).toBeCloseTo(4 / 3, 3);
    expect(typeof document.background).toBe('object');
    expect(collectAssetRefs(document)).toEqual(['p1']);
  });
});

describe('templates', () => {
  it('all templates build valid documents and every category has one', () => {
    for (const t of BUILTIN_TEMPLATES) {
      const d = t.build();
      expect(parseDocument(d)).toBeTruthy();
      expect(d.layers.length).toBeGreaterThan(1);
    }
    for (const c of TEMPLATE_CATEGORIES) {
      expect(BUILTIN_TEMPLATES.some((t) => t.category === c.id)).toBe(true);
    }
  });
});

describe('project file', () => {
  it('round-trips and rejects missing assets', () => {
    const d = createEmptyDocument('x', 100, 100);
    d.layers.push({ id: 'i', name: '', role: 'photo', type: 'image', src: 'asset:a1', naturalWidth: 10, naturalHeight: 10, crop: null, x: 0, y: 0, width: 10, height: 10, rotation: 0, opacity: 1, locked: false, visible: true, flipX: false, flipY: false, preserveOriginal: false, cornerRadius: 0, mask: 'none' });
    expect(() => buildProjectFile(d, {}, [])).toThrow();
    const pf = buildProjectFile(d, { jobNo: 'J-1' }, [{ id: 'a1', name: 'a', mime: 'image/png', data: 'AAAA' }, { id: 'unused', name: '', mime: 'image/png', data: 'BB' }]);
    expect(pf.assets).toHaveLength(1);
    const back = parseProjectFile(JSON.stringify(pf));
    expect(back.meta.jobNo).toBe('J-1');
    expect(back.document.layers[0]!.id).toBe('i');
    expect(() => parseProjectFile('{bad')).toThrow('เสียหาย');
  });
});
