import { fonts } from '../editor/fonts';

/** วัดขนาดข้อความด้วยฟอนต์จริง (หน่วย em) — ใช้คำนวณขนาดตัวอักษรให้ทับข้อความเดิมพอดี */
export async function measureEm(text: string, family: string, weight: number, lineHeight: number): Promise<{ widthEm: number; heightEm: number }> {
  await fonts.ensure(family, weight).catch(() => false);
  const g = document.createElement('canvas').getContext('2d')!;
  g.font = `${weight} 100px "${family}"`;
  const lines = text.split('\n');
  let w = 0;
  let asc = 0;
  let desc = 0;
  for (const l of lines) {
    const m = g.measureText(l || ' ');
    w = Math.max(w, m.width);
    asc = Math.max(asc, m.actualBoundingBoxAscent);
    desc = Math.max(desc, m.actualBoundingBoxDescent);
  }
  return { widthEm: w / 100, heightEm: ((lines.length - 1) * lineHeight * 100 + asc + desc) / 100 };
}

