import { describe, expect, it } from 'vitest';
import {
  buildSignDocumentFromImage,
  buildSignReferenceBrief,
  extractPalette,
  parseDocument,
  ratioLabel,
  signReadiness,
  signTextLines,
  SIGN_JOB_TYPES,
  type SignBriefInput,
} from '../src';

const base: SignBriefInput = {
  jobType: 'vinyl',
  width: 450,
  height: 200,
  unit: 'cm',
  dpi: 300,
  tone: '',
  description: '',
  texts: '',
  textMode: 'no-text',
  extra: '',
  refs: [],
};

describe('sign reference brief', () => {
  it('computes print readiness like the shop sheet (450×200 cm @300 DPI)', () => {
    const r = signReadiness({ ...base, refs: [{ name: 'ref.png', role: 'source', width: 1881, height: 836, palette: [] }] });
    expect(r.targetPx).toEqual({ width: 53150, height: 23622 });
    expect(r.ratio).toBe('9:4');
    expect(r.bleedMm).toBe(30);
    expect(r.safeMm).toBe(60);
    expect(r.notes[0]).toContain('456 × 206 ซม.');
    expect(r.refDpi?.dpi).toBeCloseTo(10.6, 1);
    expect(r.warnings.join()).toMatch(/ต่ำกว่าเป้าหมาย/);
    expect(r.recommendedDpi).toBe(72);
  });

  it('converts units and flags invalid sizes', () => {
    expect(signReadiness({ ...base, width: 4.5, height: 2, unit: 'm' }).widthMm).toBe(4500);
    expect(signReadiness({ ...base, width: 13, height: 19, unit: 'in' }).heightMm).toBeCloseTo(482.6);
    expect(signReadiness({ ...base, width: 0 }).ok).toBe(false);
    expect(ratioLabel(80, 200)).toBe('2:5');
    expect(ratioLabel(29.7, 42)).toBe('1:1.41');
  });

  it('no-text mode never sends customer text, only slot lengths', () => {
    const out = buildSignReferenceBrief({ ...base, texts: 'ร้านข้าวมันไก่เจ๊หน่อย\nโทร 081-234-5678', refs: [{ name: 'x.png', role: 'style', width: 1000, height: 500, palette: ['#FF0000'] }] });
    for (const t of [out.brief, out.prompt, out.analyze]) {
      expect(t).not.toContain('เจ๊หน่อย');
      expect(t).not.toContain('081-234-5678');
    }
    expect(out.sentTexts).toEqual([]);
    expect(out.prompt).toMatch(/ABSOLUTELY NO TEXT/);
    expect(out.prompt).toMatch(/Headline zone/);
    expect(out.prompt).toMatch(/no mockup/);
    expect(out.prompt).toMatch(/Image 1: STYLE REFERENCE/);
    expect(out.prompt).toContain('aspect ratio exactly 9:4');
  });

  it('ai-text mode quotes text exactly and warns about spelling', () => {
    const out = buildSignReferenceBrief({ ...base, textMode: 'ai-text', texts: '  งานบวช นาคสมชาย  \n\n15 ธันวาคม 2569' });
    expect(out.sentTexts).toEqual(['งานบวช นาคสมชาย', '15 ธันวาคม 2569']);
    expect(out.prompt).toContain('Headline (largest): "งานบวช นาคสมชาย"');
    expect(out.brief).toContain('หัวเรื่อง: "งานบวช นาคสมชาย"');
    expect(out.brief).toMatch(/ห้ามสะกดหรือเดา/);
  });

  it('never puts the job/customer name in the brief (it is not an input)', () => {
    const out = buildSignReferenceBrief(base);
    expect(Object.keys(base)).not.toContain('name');
    expect(out.brief).toContain('ไม่มีคำสั่งเพิ่มเติม');
    expect(out.brief).toContain('เผื่อตัด 3 ซม.');
  });

  it('every job type has sizes and margins', () => {
    for (const j of SIGN_JOB_TYPES) {
      expect(j.sizes.length).toBeGreaterThan(0);
      expect(j.safeMm).toBeGreaterThan(j.bleedMm - 1);
      expect(j.en.length).toBeGreaterThan(20);
    }
    expect(signTextLines('a\n\n b \n')).toEqual(['a', 'b']);
  });
});

describe('extractPalette', () => {
  it('finds dominant distinct colours and skips transparent pixels', () => {
    const px: number[] = [];
    for (let i = 0; i < 60; i++) px.push(250, 10, 10, 255);
    for (let i = 0; i < 30; i++) px.push(10, 10, 240, 255);
    for (let i = 0; i < 100; i++) px.push(0, 255, 0, 0);
    for (let i = 0; i < 10; i++) px.push(252, 12, 12, 255);
    const pal = extractPalette(px, 5);
    expect(pal[0]).toMatch(/^#F[A-F0-9]0[A-F0-9]0[A-F0-9]$/);
    expect(pal).toHaveLength(2);
    expect(pal[1]).toBe('#0A0AF0');
  });
});

describe('buildSignDocumentFromImage', () => {
  it('fills the bleed with a centre crop and adds editable exact text layers', () => {
    const doc = buildSignDocumentFromImage({
      name: 'ป้าย',
      jobType: 'vinyl',
      widthMm: 4500,
      heightMm: 2000,
      dpi: 72,
      image: { src: 'local_1', naturalWidth: 1536, naturalHeight: 1024 },
      texts: ['ร้านข้าวมันไก่', 'โทร 081-234-5678'],
      addTextLayers: true,
    });
    parseDocument(doc);
    const bg = doc.layers[0]!;
    expect(bg.type).toBe('image');
    expect(bg.x).toBe(-30);
    expect(bg.width).toBe(4560);
    if (bg.type === 'image') expect(bg.crop!.width / bg.crop!.height).toBeCloseTo(4560 / 2060, 3);
    const texts = doc.layers.filter((l) => l.type === 'text');
    expect(texts.map((t) => (t.type === 'text' ? t.text : ''))).toEqual(['ร้านข้าวมันไก่', 'โทร 081-234-5678']);
    expect(doc.requiredTexts).toEqual(['ร้านข้าวมันไก่', 'โทร 081-234-5678']);
    for (const t of texts) {
      expect(t.x).toBeGreaterThanOrEqual(doc.safeMm - 0.01);
      expect(t.y + t.height).toBeLessThanOrEqual(2000 - doc.safeMm + 0.01);
    }
  });

  it('ai-text images get no extra text layers', () => {
    const doc = buildSignDocumentFromImage({ name: 'x', jobType: 'poster', widthMm: 297, heightMm: 420, dpi: 300, image: { src: 'a', naturalWidth: 1024, naturalHeight: 1536 }, texts: ['a'], addTextLayers: false });
    expect(doc.layers).toHaveLength(1);
    expect(doc.requiredTexts).toEqual([]);
    expect(doc.bleedMm).toBe(3);
  });
});
