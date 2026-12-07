import { describe, expect, it } from 'vitest';
import { AI_SIGN_STYLES, AI_SIGN_SIZES, AI_SIGN_EXAMPLES, buildSignBrief, parseRequiredLines, signDpiFor } from '../src';

describe('AI sign wizard', () => {
  it('keeps required lines exactly and caps them at 8', () => {
    const r = parseRequiredLines(' บ้านดอกไม้ลิลลี่ \n\nโทร 062-345-6789\n' + Array.from({ length: 9 }, (_, i) => `บรรทัด ${i}`).join('\n'));
    expect(r.lines[0]).toBe('บ้านดอกไม้ลิลลี่');
    expect(r.lines[1]).toBe('โทร 062-345-6789');
    expect(r.lines).toHaveLength(8);
    expect(r.overflow).toBe(3);
  });

  it('adds the style brief and at most 5 unique colours', () => {
    const b = buildSignBrief({ text: 'ป้ายร้านกาแฟ', styleId: 'thai', colors: ['#c92a2a', '#C92A2A', '#111111', '#222222', '#333333', '#444444', '#555555'] });
    expect(b.prompt).toContain('ป้ายร้านกาแฟ');
    expect(b.prompt).toContain('ลายไทย');
    expect(b.colorTone.match(/#/g)).toHaveLength(5);
    const auto = buildSignBrief({ text: 'ป้าย', styleId: 'auto', colors: [] });
    expect(auto.prompt).toBe('ป้าย');
    expect(auto.colorTone).toBe('ตามความเหมาะสม');
  });

  it('picks print DPI by sign size and has valid presets', () => {
    expect(signDpiFor(240, 120)).toBe(100);
    expect(signDpiFor(600, 300)).toBe(72);
    expect(signDpiFor(80, 200)).toBe(100);
    expect(signDpiFor(29.7, 42)).toBe(300);
    expect(new Set(AI_SIGN_STYLES.map((s) => s.id)).size).toBe(AI_SIGN_STYLES.length);
    for (const s of AI_SIGN_SIZES) expect(s.widthCm * s.heightCm).toBeGreaterThan(0);
    for (const e of AI_SIGN_EXAMPLES) expect(e.text.length).toBeGreaterThan(20);
  });
});
