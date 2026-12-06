import { describe, expect, it } from 'vitest';
import { aiVariantToDocument, buildGptAssistedPrompt, buildLayoutUserText, LAYOUT_SYSTEM_PROMPT, parseGptLayoutReply } from '../src';

const req = { prompt: 'ป้ายร้านกาแฟ โทนอุ่น', widthMm: 2400, heightMm: 1200, colorTone: 'น้ำตาล', variants: 2, requiredTexts: ['บ้านกาแฟ', 'โทร 081-234-5678'], assets: [], allowGeneratedBackground: true, allowExtraCopy: false };

describe('GPT assisted mode', () => {
  it('prompt contains rules, exact customer texts, schema; never offers generated backgrounds', () => {
    const p = buildGptAssistedPrompt(req);
    expect(p).toContain(LAYOUT_SYSTEM_PROMPT);
    expect(p).toContain('«บ้านกาแฟ»');
    expect(p).toContain('«โทร 081-234-5678»');
    expect(p).toContain('"variants"');
    expect(p).toContain('ใช้ได้เฉพาะ kind="solid" หรือ "gradient"');
    expect(buildLayoutUserText(req)).toContain('240.0 × 120.0 ซม.');
  });
  it('parses a fenced reply with missing nullable fields and converts to a real document with exact texts', () => {
    const reply = 'นี่คือแบบค่ะ\n```json\n' + JSON.stringify({ variants: [{ title: 'อบอุ่น', concept: 'น้ำตาลครีม', background: { kind: 'generated', colors: ['#6B3E26', '#F3E3C3'], angle: 90 }, elements: [{ kind: 'text', name: 'ชื่อร้าน', xPct: 10, yPct: 10, wPct: 80, hPct: 30, text: 'บ้านกาฟี', fontFamily: 'Kanit', fontSizePctOfHeight: 20, color: '#FFFFFF' }] }] }) + '\n```\nหวังว่าจะชอบ';
    const r = parseGptLayoutReply(reply);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fixed).toBeGreaterThan(0);
    expect(r.data.variants[0]!.background.kind).toBe('gradient');
    const { document, report } = aiVariantToDocument(r.data.variants[0]!, { name: 'x', widthMm: 2400, heightMm: 1200, dpi: 100, assets: [], requiredTexts: req.requiredTexts });
    const texts = document.layers.filter((l) => l.type === 'text').map((l) => (l.type === 'text' ? l.text : ''));
    // ChatGPT สะกดผิด → ระบบเติมข้อความลูกค้าที่ถูกต้องให้ พร้อมคำเตือน
    expect(texts).toContain('บ้านกาแฟ');
    expect(texts).toContain('โทร 081-234-5678');
    expect(report.warnings.some((w) => w.includes('บ้านกาแฟ'))).toBe(true);
  });
  it('gives Thai errors for garbage, truncated JSON and wrong shapes', () => {
    expect(parseGptLayoutReply('สวัสดีค่ะ')).toMatchObject({ ok: false });
    expect(parseGptLayoutReply('{"variants": [{"title": "a"')).toMatchObject({ ok: false });
    const r = parseGptLayoutReply('{"variants": [{"elements": [{"kind": "banana", "xPct": 1}]}]}');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('kind');
  });
});
