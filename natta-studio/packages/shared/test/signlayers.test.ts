import { describe, expect, it } from 'vitest';
import { pickBackgroundTarget, pageCoverage } from '../src/signlayers';
import type { Layer } from '../src/document';
import {
  averageColor,
  buildLayeredSignDocument,
  detectTextBoxesByDiff,
  fallbackTextColors,
  guessTextColors,
  matchTextRegions,
  parseDocument,
  signElementPrompt,
  SIGN_REMOVE_TEXT_PROMPT,
  textSimilarity,
  type DesignTextRegion,
  type TextLayer,
  centerCropBox,
  signCanvasBand,
} from '../src';

const region = (text: string, x: number, y: number, w: number, h: number, extra: Partial<DesignTextRegion> = {}): DesignTextRegion => ({
  text,
  ink: { x, y, width: w, height: h },
  confidence: 80,
  textColor: '#C81E1E',
  backgroundColor: '#FFD43B',
  ...extra,
});

describe('text similarity', () => {
  it('ignores spaces/punctuation and scores near-misses from OCR', () => {
    expect(textSimilarity('ข้าวมันไก่ อร่อยๆ มาแล้ว', 'ข้าวมันไก่อร่อยๆ มาแล้ว!')).toBe(1);
    expect(textSimilarity('ข้าวมันไก่', 'ข้าวมนไก')).toBeGreaterThan(0.4);
    expect(textSimilarity('ไก่ทอด', 'ราคาพิเศษ')).toBeLessThan(0.2);
    expect(textSimilarity('', 'abc')).toBe(0);
  });
});

describe('match customer lines to OCR regions', () => {
  it('matches exact lines, merges words split by OCR on one row, and keeps customer spelling', () => {
    const regions = [
      region('ข้าวมันไก่', 400, 40, 300, 80),
      region('อร่อยๆ', 720, 42, 200, 78),
      region('มาแล้ว', 940, 40, 190, 80),
      region('ไกทอด', 520, 200, 120, 40), // OCR อ่านพลาด (ไม่มีไม้เอก)
      region('ไก่ต้ม', 800, 200, 120, 40),
    ];
    const out = matchTextRegions(regions, ['ข้าวมันไก่ อร่อยๆ มาแล้ว', 'ไก่ทอด', 'ไก่ต้ม'], 300);
    expect(out.map((p) => p.status)).toEqual(['matched', 'matched', 'matched']);
    expect(out[0]!.ink).toEqual({ x: 400, y: 40, width: 730, height: 80 });
    expect(out[1]!.text).toBe('ไก่ทอด'); // ข้อความลูกค้า ไม่ใช่ข้อความ OCR
    expect(out[1]!.ink!.x).toBe(520);
    expect(out[2]!.ink!.x).toBe(800);
  });

  it('assigns unreadable stylised text by reading order (guessed) and places the rest manually', () => {
    const regions = [region('~~##', 100, 30, 600, 90), region('@@', 120, 180, 300, 40), region('.', 5, 5, 3, 3)];
    const out = matchTextRegions(regions, ['ชาบูหม้อไฟ', 'บุฟเฟต์ 399', 'โทร 081-777-2468'], 300);
    expect(out.map((p) => p.status)).toEqual(['guessed', 'guessed', 'placed']);
    expect(out[0]!.ink!.y).toBe(30);
    expect(out[1]!.ink!.y).toBe(180);
    expect(out[2]!.ink).toBeNull();
  });

  it('keeps separate labels on the same row apart, but joins words of one line (regression)', () => {
    // ป้ายเมนูใต้จาน 2 ใบอยู่แถวเดียวกันแต่ห่างกัน → คนละบรรทัด
    const apart = matchTextRegions([region('', 100, 20, 800, 90), region('', 300, 250, 120, 35), region('', 540, 250, 120, 35)], ['ข้าวมันไก่', 'ไก่ทอด', 'ไก่ต้ม'], 343);
    expect(apart.map((p) => p.ink?.x)).toEqual([100, 300, 540]);
    // คำในบรรทัดเดียวกันที่ห่างแค่เว้นวรรค → รวมกรอบ
    const words = matchTextRegions([region('', 100, 20, 800, 90), region('', 300, 250, 120, 35), region('', 440, 250, 120, 35)], ['ข้าวมันไก่', 'ไก่ทอด ไก่ต้ม'], 343);
    expect(words[1]!.ink).toEqual({ x: 300, y: 250, width: 260, height: 35 });
  });

  it('falls back to OCR text when the customer gave no text (must be checked)', () => {
    const out = matchTextRegions([region('ร้านป้าแดง', 10, 100, 200, 40), region('โทร 089', 10, 20, 200, 40)], [], 300);
    expect(out.map((p) => p.text)).toEqual(['โทร 089', 'ร้านป้าแดง']);
    expect(out.every((p) => p.status === 'ocr' && p.lineIndex === -1)).toBe(true);
  });
});

describe('guess text colours from pixels', () => {
  /** พื้นเหลือง, ตัวอักษร (สี่เหลี่ยม) ด้านในขาว ขอบแดงหนา 3 px */
  function sample(withStroke: boolean) {
    const w = 60;
    const h = 30;
    const px = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        let c = [255, 212, 59];
        if (x >= 5 && x < 55 && y >= 5 && y < 25) c = withStroke && (x < 8 || x >= 52 || y < 8 || y >= 22) ? [200, 20, 30] : [255, 255, 255];
        px.set([...c, 255], i);
      }
    return { px, w, h };
  }
  it('finds white fill with a red outline', () => {
    const { px, w, h } = sample(true);
    const g = guessTextColors(px, w, h, '#FFD43B');
    expect(g.fill).toBe('#FFFFFF');
    expect(g.strokes).toEqual([{ color: '#C8141E', ratio: 0.09 }]);
  });
  it('returns no stroke for flat single-colour text', () => {
    const { px, w, h } = sample(false);
    const g = guessTextColors(px, w, h, '#FFD43B');
    expect(g.fill).toBe('#FFFFFF');
    expect(g.strokes).toEqual([]);
  });
  it('fallback picks a contrasting outline', () => {
    expect(fallbackTextColors('#FFFFFF', '#FF0000').strokes[0]!.color).toBe('#590000');
    expect(fallbackTextColors('#102A43', '#FFFFFF').strokes[0]!.color).toBe('#FFFFFF');
  });
});

describe('layered sign document', () => {
  it('builds background + hidden AI draft + text layers at the draft text positions', () => {
    const doc = buildLayeredSignDocument({
      name: 'ข้าวมันไก่',
      jobType: 'vinyl',
      widthMm: 2000,
      heightMm: 400,
      dpi: 100,
      background: { src: 'asset:bg', naturalWidth: 1500, naturalHeight: 300 },
      draft: { src: 'asset:draft', naturalWidth: 1500, naturalHeight: 300 },
      elements: [{ src: 'asset:el', naturalWidth: 400, naturalHeight: 300, name: 'ไก่ทอด' }],
      texts: [
        {
          placement: { text: 'ข้าวมันไก่', lineIndex: 0, ink: { x: 600, y: 30, width: 600, height: 90 }, status: 'matched', score: 1, textColor: '#C81E1E', backgroundColor: '#FFD43B' },
          colors: { fill: '#C81E1E', strokes: [{ color: '#5A0A0E', ratio: 0.16 }, { color: '#FFFFFF', ratio: 0.09 }] },
          fontFamily: 'Kanit',
          fontWeight: 700,
          measure: { widthEm: 4, heightEm: 1 },
        },
        {
          placement: { text: 'ไก่ต้ม', lineIndex: 1, ink: null, status: 'placed', score: 0, textColor: null, backgroundColor: null },
          colors: fallbackTextColors(null, null),
          fontFamily: 'Prompt',
          fontWeight: 600,
          measure: { widthEm: 2, heightEm: 1 },
        },
      ],
    });
    expect(() => parseDocument(doc)).not.toThrow();
    const [bg, draft, el, t1, t2] = doc.layers;
    expect(bg!.type === 'image' && bg!.src).toBe('asset:bg');
    expect(bg!.locked).toBe(true);
    expect(draft!.visible).toBe(false);
    expect(draft!.name).toContain('ต้นแบบจาก AI');
    expect(el!.name).toBe('องค์ประกอบ · ไก่ทอด');
    const a = t1 as TextLayer;
    expect(a.text).toBe('ข้าวมันไก่');
    expect(a.fill).toBe('#C81E1E');
    expect(a.strokes.map((x) => x.color)).toEqual(['#5A0A0E', '#FFFFFF']);
    // draft 1500×300 px cover 2060×460 mm (crop height) → x scale 2060/1343.5
    const sx = 2060 / (300 * (2060 / 460));
    const centerX = -30 + (900 - (1500 - 300 * (2060 / 460)) / 2) * sx;
    expect(a.x + a.width / 2).toBeCloseTo(centerX, 0);
    expect((t2 as TextLayer).name).toContain('วางเอง');
    expect(doc.requiredTexts).toEqual(['ข้าวมันไก่', 'ไก่ต้ม']);
  });

  it('keeps a text layer inside the artwork when the AI text runs past the edge (regression)', () => {
    const doc = buildLayeredSignDocument({
      name: 'x',
      jobType: 'vinyl',
      widthMm: 2000,
      heightMm: 400,
      dpi: 100,
      background: { src: 'asset:bg', naturalWidth: 1500, naturalHeight: 300 },
      draft: { src: 'asset:draft', naturalWidth: 1500, naturalHeight: 300 },
      texts: [
        {
          placement: { text: 'ข้าวมันไก่ อร่อยๆ มาแล้ว', lineIndex: 0, ink: { x: 500, y: 0, width: 1080, height: 90 }, status: 'guessed', score: 0, textColor: null, backgroundColor: null },
          colors: { fill: '#C81E1E', strokes: [] },
          fontFamily: 'Kanit',
          fontWeight: 800,
          measure: { widthEm: 9, heightEm: 1 },
        },
      ],
    });
    const t = doc.layers.find((l) => l.type === 'text')!;
    expect(t.x).toBeGreaterThanOrEqual(0);
    expect(t.y).toBeGreaterThanOrEqual(0);
    expect(t.x + t.width).toBeLessThanOrEqual(2000 + 1e-6);
  });

  it('prompts for ChatGPT keep it text-free', () => {
    expect(SIGN_REMOVE_TEXT_PROMPT).toMatch(/remove ALL text/);
    expect(signElementPrompt('ข้าวมันไก่ 1 จาน')).toMatch(/PURE WHITE/);
    expect(signElementPrompt('')).toMatch(/no text/);
  });
});

describe('text boxes from draft vs clean difference', () => {
  it('finds a headline row and a small label, ignores slight AI colour drift', () => {
    const w = 300;
    const h = 100;
    const clean = new Uint8ClampedArray(w * h * 4);
    const draft = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const base = [250, 200, 40, 255];
        clean.set(base, i);
        // AI วาดใหม่สีเพี้ยนเล็กน้อยทั้งภาพ
        const px = [base[0]! - 12, base[1]! + 10, base[2]! + 15, 255];
        // หัวเรื่อง: "ตัวอักษร" เป็นแท่งแนวตั้งเว้นระยะ (x 100–280, y 10–40)
        if (y >= 10 && y < 40 && x >= 100 && x < 280 && x % 12 < 8) px.splice(0, 3, 200, 20, 30);
        // ป้ายเล็ก (x 40–80, y 70–85)
        if (y >= 70 && y < 85 && x >= 40 && x < 80 && x % 6 < 4) px.splice(0, 3, 255, 255, 255);
        draft.set(px, i);
      }
    const boxes = detectTextBoxesByDiff(draft, clean, w, h);
    expect(boxes).toHaveLength(2);
    expect(boxes[0]!.x).toBeLessThanOrEqual(102);
    expect(boxes[0]!.x + boxes[0]!.width).toBeGreaterThanOrEqual(274);
    expect(boxes[0]!.y).toBeLessThanOrEqual(12);
    expect(boxes[1]!.y).toBeGreaterThanOrEqual(68);
    expect(averageColor(clean)).toBe('#FAC828');
  });

  it('asks the AI to keep a long sign inside a centred band, then crops exactly that band', () => {
    expect(signCanvasBand(1.5, 1.6).instruction).toBe('');
    const wide = signCanvasBand(1.5, 5);
    expect(wide.band).toBeCloseTo(0.3);
    expect(wide.instruction).toContain('horizontal band');
    expect(wide.instruction).toContain('30%');
    expect(wide.instruction).toContain('5:1');
    const tall = signCanvasBand(1, 0.25);
    expect(tall.instruction).toContain('vertical band');
    expect(centerCropBox(1536, 1024, 5)).toEqual({ left: 0, top: 358, width: 1536, height: 307 });
    expect(centerCropBox(1024, 1024, 0.5)).toEqual({ left: 256, top: 0, width: 512, height: 1024 });
  });
});


describe('pickBackgroundTarget', () => {
  const img = (id: string, role: string, x: number, y: number, w: number, h: number, extra: object = {}) =>
    ({ id, name: id, type: 'image', role, x, y, width: w, height: h, rotation: 0, opacity: 1, locked: false, visible: true, flipX: false, flipY: false, src: `asset:${id}`, preserveOriginal: false, ...extra }) as unknown as Layer;
  it('falls back to a placed image that covers the page when no layer has role=background', () => {
    const banner = img('banner', 'photo', 0, 0, 2400, 1200);
    const logo = img('logo', 'logo', 100, 100, 200, 200);
    expect(pageCoverage(banner, 2400, 1200)).toBe(1);
    expect(pickBackgroundTarget([banner, logo], 2400, 1200, null)).toMatchObject({ layer: { id: 'banner' }, via: 'cover' });
  });
  it('prefers a real background layer, then the selected image', () => {
    const bg = img('bg', 'background', 0, 0, 100, 100);
    const small = img('small', 'graphic', 10, 10, 20, 20);
    expect(pickBackgroundTarget([small, bg], 100, 100, small)).toMatchObject({ layer: { id: 'bg' }, via: 'role' });
    expect(pickBackgroundTarget([small], 100, 100, small)).toMatchObject({ layer: { id: 'small' }, via: 'selected' });
    expect(pickBackgroundTarget([small], 100, 100, null)).toBeNull();
    expect(pickBackgroundTarget([img('h', 'photo', 0, 0, 100, 100, { visible: false })], 100, 100, null)).toBeNull();
  });
});
