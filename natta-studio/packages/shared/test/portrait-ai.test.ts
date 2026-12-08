import { describe, expect, it } from 'vitest';
import {
  KEY_COLORS,
  estimateHeadBox,
  keyAlpha,
  outfitProtectLine,
  pickKeyColor,
  portraitAiOutfits,
  portraitCutoutPrompt,
  portraitOutfitPrompt,
  protectWeight,
  PORTRAIT_COLORIZE_PROMPT,
} from '../src/portrait-ai';

/** mask ของคนแบบง่าย: ศีรษะวงรี + ลำตัวกว้าง */
function personMask(w: number, h: number) {
  const m = new Uint8Array(w * h);
  const cx = w / 2;
  const headTop = Math.round(h * 0.1);
  const headW = Math.round(w * 0.24);
  const headH = Math.round(headW * 1.35);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dy = (y - (headTop + headH / 2)) / (headH / 2);
      const dx = (x - cx) / (headW / 2);
      const inHead = dx * dx + dy * dy <= 1;
      const inBody = y > headTop + headH * 1.1 && Math.abs(x - cx) < w * 0.38;
      if (inHead || inBody) m[y * w + x] = 255;
    }
  return { m, headTop, headW, headH };
}

describe('แต่งภาพบุคคลด้วย AI — กฎไม่สร้างใบหน้าใหม่', () => {
  it('หาตำแหน่งศีรษะจากรูปร่าง และแนวคอต่ำกว่าคางเสมอ', () => {
    const W = 400;
    const H = 600;
    const { m, headTop, headH } = personMask(W, H);
    const head = estimateHeadBox(m, W, H)!;
    expect(head).not.toBeNull();
    expect(head.crown).toBeGreaterThanOrEqual(headTop);
    expect(head.crown).toBeLessThanOrEqual(headTop + 2);
    expect(Math.abs(head.cx - W / 2)).toBeLessThan(3);
    const line = outfitProtectLine(head, H);
    // ใบหน้าทั้งหมด (ยอดศีรษะ–คางจริง) อยู่ในส่วนที่คงพิกเซลเดิม 100%
    for (let y = 0; y <= headTop + headH; y++) expect(protectWeight(y, line)).toBe(255);
    expect(protectWeight(line.neck, line)).toBe(0);
    expect(protectWeight(H - 1, line)).toBe(0);
    const mid = protectWeight(line.neck - line.feather / 2, line);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(255);
  });

  it('ไม่มีคนในภาพ → คืน null (ไม่เปลี่ยนชุดถ้าไม่แน่ใจ)', () => {
    expect(estimateHeadBox(new Uint8Array(100 * 100), 100, 100)).toBeNull();
  });

  it('คำสั่งเปลี่ยนชุดห้ามแก้ใบหน้าและห้ามใส่ตัวอักษร/ตรา', () => {
    const p = portraitOutfitPrompt({ outfitId: 'suit-navy' });
    expect(p).toContain('สูทกรมท่า');
    expect(p).toMatch(/Do NOT change the face/);
    expect(p).toMatch(/insignia/);
    const withRef = portraitOutfitPrompt({ hasReference: true });
    expect(withRef).toMatch(/SECOND image is the shop outfit/);
    expect(() => portraitOutfitPrompt({})).toThrow('กรุณาเลือกชุด');
    expect(portraitAiOutfits().some((o) => o.id === 'keep')).toBe(false);
    expect(PORTRAIT_COLORIZE_PROMPT).toMatch(/Do NOT change the face/);
  });

  it('เลือกสีพื้นที่ต่างจากวัตถุ และคำนวณความทึบจากระยะสี', () => {
    // ภาพโทนเขียวทั้งภาพ → ไม่ควรใช้พื้นเขียว
    const greenish = new Uint8Array(300 * 3);
    for (let i = 0; i < 300; i++) greenish.set([30, 220, 40], i * 3);
    expect(pickKeyColor(greenish, 1).name).not.toBe('green');
    const green = KEY_COLORS[0]!.rgb;
    expect(keyAlpha(0, 255, 0, green)).toBe(0);
    expect(keyAlpha(200, 30, 30, green)).toBe(255);
    const edge = keyAlpha(70, 200, 60, green);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(255);
    expect(portraitCutoutPrompt(KEY_COLORS[1]!, 'ขวดน้ำ')).toContain('#FF00FF');
  });
});
