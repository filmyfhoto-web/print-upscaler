import { describe, expect, it } from 'vitest';
import { buildStamp, graphemes, mirrorStampForBlock, ptToMm, type StampInput, type TextLayer } from '../src';

// ตัววัดจำลอง: ทุกกลุ่มอักษรกว้าง 0.6 em
const measure = (t: string, f: number) => graphemes(t).length * f * 0.6;
const base: StampInput = {
  name: 'ตรายาง',
  shape: 'round',
  widthMm: 42,
  heightMm: 42,
  border: 'double',
  topText: 'ร้านนัฐภรณ์ การพิมพ์',
  bottomText: 'จังหวัดเชียงใหม่',
  centerLines: ['ได้รับแล้ว', 'วันที่ ......'],
  stars: true,
  fontFamily: 'Sarabun',
  fontWeight: 700,
  color: '#1F3A93',
  measure,
};
const texts = (d: ReturnType<typeof buildStamp>) => d.layers.filter((l): l is TextLayer => l.type === 'text');

describe('stamp', () => {
  it('keeps Thai vowels and tone marks with their consonant', () => {
    expect(graphemes('ร้านนัฐภรณ์')).toEqual(['ร้', 'า', 'น', 'นั', 'ฐ', 'ภ', 'ร', 'ณ์']);
  });

  it('places top and bottom text on the ring, readable and inside the stamp', () => {
    const d = buildStamp(base);
    expect(d.size.widthMm).toBe(44);
    const cx = 22;
    const cy = 22;
    const top = texts(d).filter((l) => l.name.startsWith('ข้อความบน'));
    const bottom = texts(d).filter((l) => l.name.startsWith('ข้อความล่าง'));
    expect(top.map((l) => l.text).join('')).toBe('ร้านนัฐภรณ์การพิมพ์');
    expect(bottom.map((l) => l.text).join('')).toBe('จังหวัดเชียงใหม่');
    const center = (l: TextLayer) => ({ x: l.x + l.width / 2, y: l.y + l.height / 2 });
    // ทุกตัวอยู่บนวงเดียวกัน (ระยะจากจุดศูนย์กลางเท่ากัน) และอยู่ในตรายาง
    const radii = [...top, ...bottom].map((l) => Math.hypot(center(l).x - cx, center(l).y - cy));
    expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(0.01);
    expect(Math.max(...radii)).toBeLessThan(21);
    // ข้อความบน: อ่านซ้าย→ขวา ตัวแรกอยู่ซ้าย เอียงทวนเข็ม, ตัวกลางตั้งตรง, อยู่ครึ่งบน
    expect(center(top[0]!).x).toBeLessThan(cx);
    expect(top[0]!.rotation).toBeLessThan(0);
    expect(top.every((l) => center(l).y < cy)).toBe(true);
    // ข้อความล่าง: ตัวแรกอยู่ซ้าย เอียงตามเข็ม (ตัวตั้ง หัวชี้เข้าหาศูนย์กลาง), อยู่ครึ่งล่าง
    expect(center(bottom[0]!).x).toBeLessThan(cx);
    const r0 = ((bottom[0]!.rotation % 360) + 360) % 360;
    expect(r0).toBeGreaterThan(0);
    expect(r0).toBeLessThan(90);
    expect(bottom.every((l) => center(l).y > cy)).toBe(true);
    // ดาวคั่น 2 ดวง, วงนอก 2 เส้น + วงใน
    expect(texts(d).filter((l) => l.text === '★')).toHaveLength(2);
    expect(d.layers.filter((l) => l.type === 'shape')).toHaveLength(3);
  });

  it('shrinks long ring text to fit and fits centre lines inside the inner circle', () => {
    const long = buildStamp({ ...base, topText: 'บริษัท นัฐภรณ์ กรุ๊ป จำกัด สำนักงานใหญ่ เลขที่ 123 ถนนสุขุมวิท', centerLines: ['อนุมัติ'] });
    const top = texts(long).filter((l) => l.name.startsWith('ข้อความบน'));
    const short = texts(buildStamp(base)).filter((l) => l.name.startsWith('ข้อความบน'));
    expect(top[0]!.fontSize).toBeLessThan(short[0]!.fontSize);
    const c = texts(long).find((l) => l.text === 'อนุมัติ')!;
    expect(measure('อนุมัติ', ptToMm(c.fontSize))).toBeLessThan(2 * (21 - 0.6 - 0.5 - 0.35 - 0.4 - 42 * 0.5 * 0.28 - 0.8));
  });

  it('builds rect stamps as stacked lines and oval stamps on an ellipse', () => {
    const r = buildStamp({ ...base, shape: 'rect', widthMm: 60, heightMm: 30, topText: 'ชำระเงินแล้ว', bottomText: '', centerLines: ['NATTA GROUP'] });
    expect(texts(r).map((l) => l.text)).toEqual(['ชำระเงินแล้ว', 'NATTA GROUP']);
    expect(texts(r).every((l) => l.rotation === 0)).toBe(true);
    const o = buildStamp({ ...base, shape: 'oval', widthMm: 60, heightMm: 40 });
    expect(o.size.widthMm).toBe(62);
    expect(o.size.heightMm).toBe(42);
    expect(() => buildStamp({ ...base, widthMm: 5, heightMm: 5 })).toThrow();
  });

  it('keeps long top/bottom arc text clear of the side stars', () => {
    const d = buildStamp({ ...base, topText: 'บริษัท นัฐภรณ์ การพิมพ์ แอนด์ ดีไซน์ สตูดิโอ จำกัด (สำนักงานใหญ่)', bottomText: 'โทร 08x-xxx-xxxx กรุงเทพมหานคร', stars: true });
    const cy = d.size.heightMm / 2;
    const star = texts(d).find((l) => l.text === '★')!;
    const starHalf = ptToMm(star.fontSize);
    for (const l of texts(d)) {
      const y = l.y + l.height / 2;
      if (l.name.startsWith('ข้อความบน')) expect(y).toBeLessThan(cy - starHalf);
      if (l.name.startsWith('ข้อความล่าง')) expect(y).toBeGreaterThan(cy + starHalf);
    }
  });

  it('mirrors for block-making in pure black', () => {
    const d = buildStamp(base);
    const m = mirrorStampForBlock(d);
    const W = d.size.widthMm;
    d.layers.forEach((l, i) => {
      const n = m.layers[i]!;
      expect(n.x + n.width / 2).toBeCloseTo(W - (l.x + l.width / 2));
      expect(n.rotation).toBeCloseTo(-l.rotation);
      expect(n.flipX).toBe(!l.flipX);
      if (n.type === 'text') expect(n.fill).toBe('#000000');
      if (n.type === 'shape') expect(n.stroke).toBe('#000000');
    });
    expect(m.background).toBe('#FFFFFF');
  });
});
