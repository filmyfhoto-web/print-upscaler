import { describe, expect, it } from 'vitest';
import { connectionErrorMessage } from '../src/lib/net-error';

describe('connectionErrorMessage', () => {
  it('reachable server from a web origin → CORS hint naming the exact origin', () => {
    const m = connectionErrorMessage('https://api.example', true, 'https://natta-studio-web-abc.onrender.com');
    expect(m).toContain('CORS_ORIGINS');
    expect(m).toContain('https://natta-studio-web-abc.onrender.com');
  });
  it('unreachable server or non-http origin (Electron file://) → generic connection message', () => {
    expect(connectionErrorMessage('https://api.example', false, 'https://web.example')).toContain('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
    expect(connectionErrorMessage('https://api.example', true, 'file://')).toContain('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
    expect(connectionErrorMessage('https://api.example', true, null)).not.toContain('CORS');
  });
});
