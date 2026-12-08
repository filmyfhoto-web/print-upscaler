import { describe, expect, it } from 'vitest';
import { assets } from '../src/lib/assets';

describe('assets.load', () => {
  // regression: เดิม p.finally() สร้าง promise ที่ไม่มีใคร catch → หน้าเว็บขึ้น unhandled rejection ทุกครั้งที่หาไฟล์ไม่เจอ
  it('missing local file rejects once, without an unhandled rejection, and can be retried', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (r: unknown) => unhandled.push(r);
    process.on('unhandledRejection', onUnhandled);
    try {
      await expect(assets.load('local_missing123')).rejects.toThrow('ไม่พบไฟล์ภาพ local_missing123');
      await new Promise((r) => setTimeout(r, 20));
      expect(unhandled).toEqual([]);
      // ไม่ค้างในรายการรอ → เรียกซ้ำได้ (ไม่ใช่ promise เดิมที่ล้มเหลว)
      await expect(assets.load('local_missing123')).rejects.toThrow();
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
