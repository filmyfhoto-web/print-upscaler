import { describe, expect, it } from 'vitest';
import { buildZip, crc32 } from '../src/lib/zip';

/** อ่าน ZIP แบบ store กลับ (ผ่าน central directory) เพื่อตรวจโครงสร้าง */
function readZip(z: Uint8Array) {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
  const eocd = z.length - 22;
  expect(v.getUint32(eocd, true)).toBe(0x06054b50);
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out: Array<{ name: string; data: Uint8Array; crc: number }> = [];
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50);
    const crc = v.getUint32(p + 16, true);
    const size = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true);
    const off = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(z.subarray(p + 46, p + 46 + nlen));
    expect(v.getUint32(off, true)).toBe(0x04034b50);
    const lnlen = v.getUint16(off + 26, true);
    out.push({ name, crc, data: z.subarray(off + 30 + lnlen, off + 30 + lnlen + size) });
    p += 46 + nlen;
  }
  return out;
}

describe('zip (store) writer', () => {
  it('computes standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('hello'))).toBe(0x3610a686);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('writes Thai file names and exact file bytes', () => {
    const a = new Uint8Array([1, 2, 3, 4, 5]);
    const b = new TextEncoder().encode('ภาพที่สอง');
    const z = buildZip([
      { name: 'รูปลูกค้า-1.png', data: a },
      { name: 'b.jpg', data: b },
    ]);
    const files = readZip(z);
    expect(files.map((f) => f.name)).toEqual(['รูปลูกค้า-1.png', 'b.jpg']);
    expect([...files[0]!.data]).toEqual([...a]);
    expect(files[1]!.crc).toBe(crc32(b));
    expect(new DataView(z.buffer).getUint16(6, true) & 0x0800).toBe(0x0800); // UTF-8 flag
  });
});
