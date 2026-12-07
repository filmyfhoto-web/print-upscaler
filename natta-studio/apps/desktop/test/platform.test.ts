import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { setPngDpi, setJpegDpi } from '../src/lib/platform';

/** ใช้ libvips (sharp) อ่านค่า DPI ที่เขียนลงไฟล์จริง */
async function density(blob: Blob) {
  return (await sharp(Buffer.from(await blob.arrayBuffer())).metadata()).density;
}

describe('DPI metadata written into browser-encoded files', () => {
  it('PNG: inserts pHYs and replaces an existing one', async () => {
    const png = await sharp({ create: { width: 8, height: 6, channels: 3, background: '#3f82c4' } }).png().toBuffer();
    const out = await setPngDpi(new Blob([new Uint8Array(png)]), 300);
    expect(await density(out)).toBe(300);
    const again = await setPngDpi(out, 150);
    expect(await density(again)).toBe(150);
    // ตัวภาพยังถอดรหัสได้และขนาดเท่าเดิม
    const m = await sharp(Buffer.from(await again.arrayBuffer())).metadata();
    expect([m.width, m.height]).toEqual([8, 6]);
    // มี pHYs ชิ้นเดียว
    const bytes = Buffer.from(await again.arrayBuffer());
    expect(bytes.toString('latin1').split('pHYs').length - 1).toBe(1);
  });

  it('JPEG: sets JFIF density', async () => {
    const jpg = await sharp({ create: { width: 8, height: 6, channels: 3, background: '#102a43' } }).jpeg().toBuffer();
    // ไฟล์จาก libvips ไม่มี APP0/JFIF → ต้องแทรกให้
    const out = await setJpegDpi(new Blob([new Uint8Array(jpg)]), 240);
    expect(await density(out)).toBe(240);
    // มี JFIF แล้ว → แก้ค่าเดิม ไม่แทรกซ้ำ
    const again = await setJpegDpi(out, 300);
    expect(await density(again)).toBe(300);
    expect(again.size).toBe(out.size);
    const m = await sharp(Buffer.from(await again.arrayBuffer())).metadata();
    expect([m.width, m.height]).toEqual([8, 6]);
  });
});
