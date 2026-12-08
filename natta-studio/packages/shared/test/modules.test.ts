import { describe, expect, it } from 'vitest';
import { STUDIO_MODULES, MODULE_GROUPS, TEMPLATE_CATEGORIES, enabledModules, parseModuleList } from '../src';

describe('studio modules (V4 menu)', () => {
  it('has unique ids and every module belongs to a known group', () => {
    const ids = STUDIO_MODULES.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    const groups = new Set(MODULE_GROUPS.map((g) => g.id));
    for (const m of STUDIO_MODULES) expect(groups.has(m.group)).toBe(true);
    for (const g of MODULE_GROUPS) expect(STUDIO_MODULES.some((m) => m.group === g.id)).toBe(true);
  });

  it('never marks a module usable without a real action, and planned modules have no action', () => {
    for (const m of STUDIO_MODULES) {
      if (m.status === 'planned') {
        expect(m.action.kind).toBe('none');
        expect(m.phase).toBeGreaterThan(0);
      } else {
        expect(m.action.kind).not.toBe('none');
      }
      expect(m.note.length).toBeGreaterThan(5);
    }
  });

  it('template shortcuts point at real template categories', () => {
    const cats = new Set<string>(TEMPLATE_CATEGORIES.map((c) => c.id));
    for (const m of STUDIO_MODULES) if (m.action.kind === 'templates' && m.action.category) expect(cats.has(m.action.category)).toBe(true);
  });

  it('the "start from an image" hub and prompt library open real UI', () => {
    const hub = STUDIO_MODULES.find((m) => m.id === 'image-hub');
    expect(hub?.status).toBe('ready');
    expect(hub?.action).toEqual({ kind: 'openDialog', dialog: 'imageHub' });
    expect(STUDIO_MODULES.find((m) => m.id === 'lib-prompt')?.action).toEqual({ kind: 'openDialog', dialog: 'prompts' });
    // Photo Lab: หน้าจอเต็ม ปิดได้ด้วย Feature Flag (DISABLED_MODULES=photo-lab) และบอกตามจริงว่าส่วนไหนต้องใช้ AI
    const lab = STUDIO_MODULES.find((m) => m.id === 'photo-lab');
    expect(lab?.action).toEqual({ kind: 'photoLab' });
    expect(lab?.status).toBe('partial');
    expect(lab?.note).toMatch(/ไม่ใช่ระบบตรวจจับใบหน้า/);
  });

  it('feature flags disable modules and ignore unknown ids', () => {
    expect(parseModuleList(' sticker, nope ,batch,')).toEqual(['sticker', 'batch']);
    expect(parseModuleList(undefined)).toEqual([]);
    const on = enabledModules(['sticker']);
    expect(on.some((m) => m.id === 'sticker')).toBe(false);
    expect(on.length).toBe(STUDIO_MODULES.length - 1);
  });
});
