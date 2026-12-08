import { describe, expect, it } from 'vitest';
import {
  FACE_OPTIONS,
  LAB_SIZES,
  LAB_TASKS,
  OUTFIT_CATEGORIES,
  OUTFIT_TEMPLATES,
  PHOTO_LAB_DEFAULTS,
  aiOnlySelections,
  applyTask,
  aspectLabel,
  buildPhotoLabBrief,
  buildPhotoLabDocument,
  coverCrop,
  flowerCornersSvg,
  framingOf,
  labPx,
  needsCutout,
  outfitSvg,
  parsePhotoLabSettings,
  photoLabLocalOps,
  printCheck,
  readImageDpi,
  searchOutfits,
  toggleOption,
  isSupportedLabFile,
  isHeic,
} from '../src';

describe('photo lab options & tasks', () => {
  it('has the 8 quick tasks, 13 print sizes and every requested outfit category', () => {
    expect(LAB_TASKS.map((t) => t.label)).toEqual(['รูปติดบัตร', 'รูปสมัครงาน', 'รูปนักเรียน', 'รูปข้าราชการ', 'รูปรับปริญญา', 'รูปหน้าศพ', 'ซ่อมภาพเก่า', 'แต่งภาพบุคคลทั่วไป']);
    expect(LAB_SIZES.map((s) => s.label)).toContain('16 × 24 นิ้ว');
    expect(LAB_SIZES).toHaveLength(13);
    expect(OUTFIT_CATEGORIES).toHaveLength(15);
    for (const c of OUTFIT_CATEGORIES.filter((c) => c.id !== 'custom')) expect(OUTFIT_TEMPLATES.some((o) => o.category === c.id)).toBe(true);
    for (const label of ['ชุดไทยจักรี', 'ชุดไทยจิตรลดา', 'ชุดไทยอมรินทร์', 'ชุดไทยดุสิต', 'ชุดไทยศิวาลัย', 'ชุดไทยเรือนต้น', 'ชุดราชปะแตน', 'ชุดพระราชทาน (ชาย)'])
      expect(OUTFIT_TEMPLATES.some((o) => o.label === label)).toBe(true);
    expect(new Set(OUTFIT_TEMPLATES.map((o) => o.id)).size).toBe(OUTFIT_TEMPLATES.length);
  });

  it('applying a task sets sensible defaults and always keeps face lock on', () => {
    const id = applyTask(PHOTO_LAB_DEFAULTS, 'idcard');
    expect(id.size.id).toBe('1in');
    expect(id.background).toMatchObject({ mode: 'solid', color: '#3D7DCA' });
    expect(framingOf(id)).toBe('auto');
    expect(id.face[0]).toBe('lockFace');
    const mem = applyTask(PHOTO_LAB_DEFAULTS, 'memorial');
    expect(mem.frame).toMatchObject({ frameId: 'memorial-black-ribbon', flowers: true });
    expect(mem.restore).toContain('keepFace');
    expect(toggleOption(['lockFace'], 'lockFace')).toEqual(['lockFace']);
    expect(toggleOption(['front', 'auto'], 'half')).toEqual(['front', 'half']);
    expect(toggleOption(['front', 'half'], 'front')).toEqual(['half']);
  });

  it('restores saved settings safely', () => {
    expect(parsePhotoLabSettings({ junk: 1 })).toEqual(PHOTO_LAB_DEFAULTS);
    const s = parsePhotoLabSettings({ ...PHOTO_LAB_DEFAULTS, face: ['smoothSkin'], pose: ['auto', 'half'] });
    expect(s.face).toEqual(['lockFace', 'smoothSkin']);
    expect(s.pose).toEqual(['half']);
  });

  it('local ops only include real non-generative processing; AI-only choices are listed honestly', () => {
    const s = { ...applyTask(PHOTO_LAB_DEFAULTS, 'restore'), face: ['lockFace', 'faceLight', 'smoothSkin'], outfit: 'suit-navy', restore: ['denoise', 'scratches', 'faded', 'levels', 'sharpen', 'colorize', 'keepFace'] };
    // ผิวเนียน = ฟิลเตอร์ในเครื่องเฉพาะโทนผิว (ไม่ใช้ AI ไม่สร้างหน้าใหม่)
    expect(photoLabLocalOps(s).map((o) => o.op)).toEqual(['removeDust', 'denoise', 'autoLevels', 'whiteBalance', 'adjust', 'adjust', 'smoothSkin', 'sharpen']);
    expect(aiOnlySelections(s)).toEqual(['ปรับภาพขาวดำเป็นภาพสี', 'เปลี่ยนเป็นสูทกรมท่า']);
    expect(needsCutout(s)).toBe(false);
    expect(needsCutout(applyTask(PHOTO_LAB_DEFAULTS, 'idcard'))).toBe(true);
  });
});

describe('photo lab image info', () => {
  it('labels aspect ratios like a photo shop', () => {
    expect(aspectLabel(1000, 1000)).toBe('1:1');
    expect(aspectLabel(1200, 1800)).toBe('2:3');
    expect(aspectLabel(1800, 1200)).toBe('3:2');
    expect(aspectLabel(2480, 3508)).toBe('1:√2 (A)');
    expect(aspectLabel(1000, 777)).toBe('1.29:1');
  });

  it('checks print resolution for the chosen size', () => {
    expect(printCheck(1200, 1800, { widthMm: 101.6, heightMm: 152.4 }, 300).level).toBe('ok');
    expect(printCheck(600, 900, { widthMm: 101.6, heightMm: 152.4 }, 300)).toMatchObject({ level: 'low', effectiveDpi: 150 });
    expect(printCheck(300, 450, { widthMm: 101.6, heightMm: 152.4 }, 300).level).toBe('very-low');
    expect(printCheck(1200, 1800, { widthMm: 101.6, heightMm: 152.4 }, 300).maxWidthCm).toBeCloseTo(10.16, 1);
    expect(labPx(25.4, 300)).toBe(300);
  });

  it('reads embedded DPI from PNG pHYs and JPEG JFIF', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 9, 0x70, 0x48, 0x59, 0x73, 0, 0, 0x2e, 0x23, 0, 0, 0x2e, 0x23, 1, 0, 0, 0, 0]);
    expect(readImageDpi(png)).toBe(300);
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, 0x01, 0x2c, 0x01, 0x2c, 0, 0, 0xff, 0xda]);
    expect(readImageDpi(jpg)).toBe(300);
    expect(readImageDpi(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('accepts JPG/PNG/WebP/HEIC only', () => {
    expect(isSupportedLabFile('a.HEIC', '')).toBe(true);
    expect(isHeic('a.heic', '')).toBe(true);
    expect(isSupportedLabFile('a.webp', 'image/webp')).toBe(true);
    expect(isSupportedLabFile('a.gif', 'image/gif')).toBe(false);
    expect(isSupportedLabFile('a.pdf', 'application/pdf')).toBe(false);
  });
});

describe('photo lab AI brief', () => {
  it('collects every selection, enforces face/text rules and never contains customer names', () => {
    const s = { ...applyTask(PHOTO_LAB_DEFAULTS, 'graduation'), outfit: 'gown-gold', extra: 'ปรับแถบครุยเป็นสีชมพู', frame: { ...PHOTO_LAB_DEFAULTS.frame, frameId: 'graduation-navy-gold', lines: ['นายสมชาย ใจดี', 'บัณฑิตวิศวกรรมศาสตร์'] } };
    const b = buildPhotoLabBrief(s, { width: 3000, height: 4000 });
    expect(b).toContain('รูปรับปริญญา');
    expect(b).toContain('8 × 10 นิ้ว');
    expect(b).toContain('2400 × 3000 พิกเซล');
    expect(b).toContain(FACE_OPTIONS[0]!.brief);
    expect(b).toContain('ห้ามเพิ่ม ลบ หรือแก้ตัวอักษร');
    expect(b).toContain('ครุยดำแถบทอง');
    expect(b).toContain('ปรับแถบครุยเป็นสีชมพู');
    expect(b).toContain('ฉากสตูดิโอ');
    expect(b).not.toContain('สมชาย');
    expect(b).not.toContain('บัณฑิตวิศวกรรมศาสตร์');
  });

  it('describes kept outfit, transparent background and grayscale originals', () => {
    const s = { ...PHOTO_LAB_DEFAULTS, background: { ...PHOTO_LAB_DEFAULTS.background, mode: 'transparent' as const } };
    const b = buildPhotoLabBrief(s, { width: 100, height: 100, isGrayscale: true });
    expect(b).toContain('คงชุดเดิม');
    expect(b).toContain('พื้นโปร่งใส');
    expect(b).toContain('คงเป็นภาพขาวดำ');
  });
});

describe('photo lab composition', () => {
  const person = { src: 'asset:p', naturalWidth: 1000, naturalHeight: 1500 };
  it('builds a print document: background, exact person pixels, frame and real text', () => {
    const s = { ...applyTask(PHOTO_LAB_DEFAULTS, 'memorial'), frame: { ...PHOTO_LAB_DEFAULTS.frame, frameId: 'memorial-black-ribbon', flowers: true, lines: ['คุณแม่ สมศรี', ' '] } };
    const doc = buildPhotoLabDocument({ name: 'x', settings: s, person, crop: { x: 100, y: 100, width: 800, height: 1000 }, flowers: { src: 'asset:f', naturalWidth: 1000, naturalHeight: 1500 } });
    expect(doc.size.widthMm).toBeCloseTo(304.8);
    expect(doc.size.dpi).toBe(300);
    const photo = doc.layers.find((l) => l.type === 'image' && l.role === 'photo');
    expect(photo && photo.type === 'image' && photo.preserveOriginal).toBe(true);
    const texts = doc.layers.filter((l) => l.type === 'text');
    expect(texts.map((t) => (t.type === 'text' ? t.text : ''))).toEqual(['คุณแม่ สมศรี']);
    expect(doc.requiredTexts).toEqual(['คุณแม่ สมศรี']);
    expect(doc.layers.some((l) => l.name === 'ดอกไม้ประดับ')).toBe(true);
    // ครอปปรับให้สัดส่วนตรงพื้นที่ภาพ และอยู่ในภาพ
    if (photo?.type === 'image' && photo.crop) {
      expect(photo.crop.width / photo.crop.height).toBeCloseTo(photo.width / photo.height, 3);
      expect(photo.crop.x).toBeGreaterThanOrEqual(0);
    }
  });

  it('contain mode shows the whole person; cover crop centres', () => {
    const s = { ...PHOTO_LAB_DEFAULTS };
    const doc = buildPhotoLabDocument({ name: 'x', settings: s, person, crop: null, contain: true });
    const photo = doc.layers[0]!;
    expect(photo.height).toBeLessThanOrEqual(s.size.heightMm + 0.001);
    expect(coverCrop(2000, 1000, 1)).toEqual({ x: 500, y: 0, width: 1000, height: 1000 });
  });

  it('renders outfit and flower illustrations as standalone SVG without people', () => {
    for (const o of OUTFIT_TEMPLATES) {
      const svg = outfitSvg(o.spec);
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg).not.toMatch(/<text|<image/);
    }
    expect(flowerCornersSvg(300, 450)).toContain('viewBox="0 0 1000 1500"');
    expect(searchOutfits('ครุย', null).length).toBeGreaterThanOrEqual(5);
    expect(searchOutfits('', 'thai').every((o) => o.category === 'thai' || o.id === 'keep')).toBe(true);
  });
});

describe('real shop outfit photo in brief', () => {
  it('numbers the attached images and copies the real outfit exactly, face from image 1', () => {
    const b = buildPhotoLabBrief({ ...PHOTO_LAB_DEFAULTS, outfit: 'custom:local_abc' }, { width: 800, height: 1000 }, { outfitLabel: 'ปกติขาว (ชาย) ของร้าน' });
    expect(b).toContain('ภาพที่ 1 = ภาพบุคคล');
    expect(b).toContain('ภาพที่ 2 = ภาพชุดจริงของร้าน "ปกติขาว (ชาย) ของร้าน"');
    expect(b).toMatch(/ห้ามเพิ่มหรือเดาเครื่องหมายเอง/);
    expect(b).toMatch(/ใบหน้าและศีรษะใช้จากภาพที่ 1 เท่านั้น/);
    expect(b).not.toContain('local_abc');
  });
  it('keeps old behaviour without a label', () => {
    const b = buildPhotoLabBrief({ ...PHOTO_LAB_DEFAULTS, outfit: 'custom:x' });
    expect(b).toContain('ภาพที่ 2 = ภาพชุดจริงของร้าน');
    expect(buildPhotoLabBrief(PHOTO_LAB_DEFAULTS)).not.toContain('ภาพที่ 2');
  });
});
