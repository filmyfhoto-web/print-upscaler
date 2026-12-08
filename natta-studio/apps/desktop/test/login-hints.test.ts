import { describe, expect, it } from 'vitest';
import { loginHints } from '../src/lib/login-hints';

describe('loginHints', () => {
  it('warns about a Thai keyboard, Caps Lock and stray spaces', () => {
    expect(loginHints('admin', 'Natta2026', false)).toEqual([]);
    expect(loginHints('admin', 'ืฟาาฟ', false)[0]).toContain('ภาษาไทย');
    expect(loginHints('ฟกทรื', 'x', false)[0]).toContain('ภาษาไทย');
    expect(loginHints('admin', 'x', true)[0]).toContain('Caps Lock');
    expect(loginHints('admin', 'pass ', false)[0]).toContain('ช่องว่าง');
  });
});
