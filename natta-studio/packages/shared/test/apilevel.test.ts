import { describe, expect, it } from 'vitest';
import { API_FEATURES, API_LEVEL, outdatedServerMessage, serverApiLevel, serverSupports } from '../src/apilevel';

describe('ระดับ API ของเซิร์ฟเวอร์', () => {
  it('เซิร์ฟเวอร์รุ่นเก่าที่ไม่ส่ง apiLevel = ระดับ 0 และถือว่าเก่า', () => {
    const old = { ok: true, service: 'natta-ai-design-studio', version: '0.1.0' };
    expect(serverApiLevel(old)).toBe(0);
    expect(serverSupports(old, 'ai-sign-design')).toBe(false);
    const msg = outdatedServerMessage(old);
    expect(msg).toContain('natta-studio-api');
    expect(msg).toContain('Deploy');
  });

  it('เซิร์ฟเวอร์ระดับปัจจุบันไม่มีคำเตือน และมีทุกความสามารถ', () => {
    const h = { ok: true, apiLevel: API_LEVEL, commit: 'abc1234' };
    expect(outdatedServerMessage(h)).toBeNull();
    for (const f of Object.keys(API_FEATURES) as Array<keyof typeof API_FEATURES>) expect(serverSupports(h, f)).toBe(true);
  });

  it('ระดับใด ๆ ใน API_FEATURES ไม่เกิน API_LEVEL', () => {
    for (const lvl of Object.values(API_FEATURES)) expect(lvl).toBeLessThanOrEqual(API_LEVEL);
  });

  it('แสดง commit ในข้อความเมื่อมี และกันค่าแปลก ๆ', () => {
    expect(outdatedServerMessage({ ok: true, apiLevel: 2, commit: 'deadbee' })).toContain('deadbee');
    expect(serverApiLevel({ ok: true, apiLevel: Number.NaN })).toBe(0);
    expect(serverApiLevel(null)).toBe(0);
  });
});
