import { describe, expect, it, beforeEach } from 'vitest';
import { PHOTO_LAB_DEFAULTS } from '@natta/shared';
import { formatBytes, labOutName, loadLabSettings, saveLabSettings, toLabBlob } from '../src/photolab/labdata';

describe('Photo Lab — งานในเครื่อง', () => {
  beforeEach(() => localStorage.clear());

  it('บันทึก/อ่านการตั้งค่าอัตโนมัติ และค่าที่เสียใช้ค่าเริ่มต้น', () => {
    expect(loadLabSettings()).toEqual(PHOTO_LAB_DEFAULTS);
    saveLabSettings({ ...PHOTO_LAB_DEFAULTS, dpi: 600, extra: 'คงแว่นตาไว้' });
    expect(loadLabSettings().dpi).toBe(600);
    expect(loadLabSettings().extra).toBe('คงแว่นตาไว้');
    localStorage.setItem('natta.photolab.v1', '{broken');
    expect(loadLabSettings()).toEqual(PHOTO_LAB_DEFAULTS);
  });

  it('ล็อกใบหน้าเปิดเสมอ แม้ค่าที่บันทึกไว้จะไม่มี', () => {
    localStorage.setItem('natta.photolab.v1', JSON.stringify({ ...PHOTO_LAB_DEFAULTS, face: ['smoothSkin'] }));
    expect(loadLabSettings().face).toEqual(['lockFace', 'smoothSkin']);
  });

  it('ชื่อไฟล์ผลลัพธ์ไม่ทับต้นฉบับ และตัดอักขระที่ใช้ในชื่อไฟล์ไม่ได้', () => {
    expect(labOutName('รูปติดบัตร.jpg')).toBe('รูปติดบัตร-NATTA');
    expect(labOutName('a/b:c?.png')).toBe('a_b_c_-NATTA');
    expect(labOutName('.png')).toBe('ภาพ-NATTA');
  });

  it('ปฏิเสธไฟล์ที่ไม่ใช่ภาพ / ใหญ่เกิน และรับ JPG ที่ไม่มีชนิดไฟล์', async () => {
    await expect(toLabBlob(new File(['x'], 'doc.pdf', { type: 'application/pdf' }))).rejects.toThrow(/ไม่รองรับ/);
    const big = new File([new Uint8Array(41 * 1024 * 1024)], 'big.jpg', { type: 'image/jpeg' });
    await expect(toLabBlob(big)).rejects.toThrow(/40 MB/);
    const r = await toLabBlob(new File([new Uint8Array([0xff, 0xd8])], 'a.JPG', { type: '' }));
    expect(r.blob.type).toBe('image/jpeg');
    expect(r.name).toBe('a.JPG');
  });

  it('แสดงขนาดไฟล์อ่านง่าย', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(70 * 1024)).toBe('70 KB');
    expect(formatBytes(2.04 * 1024 * 1024)).toBe('2.0 MB');
  });
});
