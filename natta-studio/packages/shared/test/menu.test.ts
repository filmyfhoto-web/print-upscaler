import { describe, expect, it } from 'vitest';
import { MENU_THEMES, buildMenuDocument, buildMenuLayers, parseDocument, parseMenuText, preflight, splitColumns, type MenuEntry, type TextLayer } from '../src';

describe('menu text parsing', () => {
  it('reads items, prices in many forms and headings exactly as typed', () => {
    const { entries, warnings } = parseMenuText(`# เครื่องดื่ม
กาแฟเย็น 50
ชาไทย | 45 บาท
โกโก้ ..... 1,200.-
ข้าวผัดกุ้ง 60/80
ของหวาน:
บิงซู ฿89
น้ำเปล่า`);
    expect(entries).toEqual([
      { kind: 'heading', text: 'เครื่องดื่ม' },
      { kind: 'item', name: 'กาแฟเย็น', price: '50' },
      { kind: 'item', name: 'ชาไทย', price: '45 บาท' },
      { kind: 'item', name: 'โกโก้', price: '1,200.-' },
      { kind: 'item', name: 'ข้าวผัดกุ้ง', price: '60/80' },
      { kind: 'heading', text: 'ของหวาน' },
      { kind: 'item', name: 'บิงซู', price: '฿89' },
      { kind: 'item', name: 'น้ำเปล่า', price: '' },
    ]);
    expect(warnings).toHaveLength(1);
  });
  it('keeps numbers inside a name (e.g. "เซ็ต 2 คน 199")', () => {
    expect(parseMenuText('เซ็ต 2 คน 199').entries[0]).toEqual({ kind: 'item', name: 'เซ็ต 2 คน', price: '199' });
  });
});

describe('menu layout', () => {
  const entries: MenuEntry[] = parseMenuText(
    ['# กาแฟ', ...Array.from({ length: 9 }, (_, i) => `เมนูกาแฟที่ ${i + 1} ${40 + i * 5}`), '# ชา', ...Array.from({ length: 6 }, (_, i) => `ชาเย็นสูตร ${i + 1} ${45 + i}`)].join('\n'),
  ).entries;
  const base = { widthMm: 600, heightMm: 900, safeMm: 20, title: 'ร้านบ้านกาแฟ', footer: 'โทร 081-234-5678', entries, columns: 2 as const, fontFamily: 'Kanit', theme: MENU_THEMES[0]!, separators: true };

  it('splits columns evenly and never leaves a heading at the bottom', () => {
    const cols = splitColumns(entries, 2);
    expect(cols).toHaveLength(2);
    for (const c of cols) expect(c[c.length - 1]!.kind).toBe('item');
    expect(Math.abs(cols[0]!.length - cols[1]!.length)).toBeLessThanOrEqual(3);
  });

  it('keeps every text inside the safe area and all customer texts required', () => {
    const { layers, requiredTexts } = buildMenuLayers(base);
    const texts = layers.filter((l): l is TextLayer => l.type === 'text');
    expect(texts.length).toBe(1 + 2 + 15 * 2 + 1);
    for (const l of layers) {
      expect(l.x).toBeGreaterThanOrEqual(20 - 0.01);
      expect(l.y).toBeGreaterThanOrEqual(20 - 0.01);
      expect(l.x + l.width).toBeLessThanOrEqual(580 + 0.01);
      expect(l.y + l.height).toBeLessThanOrEqual(880 + 0.01);
    }
    expect(requiredTexts).toContain('เมนูกาแฟที่ 9');
    expect(requiredTexts).toContain('80');
    expect(requiredTexts).toContain('โทร 081-234-5678');
    // ราคาชิดขวาในคอลัมน์
    const price = texts.find((t) => t.text === '40')!;
    expect(price.textAlign).toBe('right');
  });

  it('builds a valid document that passes required-text/overflow preflight', () => {
    const doc = parseDocument(buildMenuDocument({ ...base, name: 'เมนู', dpi: 150, bleedMm: 3 }));
    expect(doc.background).toBe(MENU_THEMES[0]!.background);
    const codes = preflight(doc, { exportDpi: 150 }).map((i) => i.code);
    expect(codes).not.toContain('required-text');
    expect(codes).not.toContain('text-outside');
    expect(codes).not.toContain('safe-zone');
  });

  it('shrinks font for long names so they fit the column', () => {
    const long = buildMenuLayers({ ...base, entries: parseMenuText('ข้าวผัดกุ้งแม่น้ำเผาซีอิ๊วพิเศษไข่ดาวสองฟองไส้กรอก 250').entries });
    const short = buildMenuLayers({ ...base, entries: parseMenuText('ข้าวผัด 50').entries });
    expect(long.itemFontPt).toBeLessThan(short.itemFontPt);
  });
});

describe('menu column split', () => {
  it('prefers breaking at category headings when columns stay balanced', () => {
    const e = parseMenuText('# กาแฟ\nก 1\nข 2\nค 3\nง 4\n# ชา\nจ 1\nฉ 2\nช 3\nซ 4\n# ขนม\nฌ 1\nญ 2').entries;
    const cols = splitColumns(e, 3);
    expect(cols.map((c) => c[0]!.kind)).toEqual(['heading', 'heading', 'heading']);
  });
  it('handles fewer entries than columns and lists without headings', () => {
    expect(splitColumns(parseMenuText('ก 1').entries, 3)).toHaveLength(1);
    const cols = splitColumns(parseMenuText(Array.from({ length: 7 }, (_, i) => `เมนู${i} ${i}`).join('\n')).entries, 2);
    expect(cols.map((c) => c.length)).toEqual([4, 3]);
  });
});
