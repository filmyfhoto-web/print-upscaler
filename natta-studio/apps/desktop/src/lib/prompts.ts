/** พร้อมท์ของร้าน (บันทึกเอง) — เก็บในเครื่องนี้ (localStorage) ไม่ส่งไปไหน; ส่งต่อเครื่องอื่นด้วยไฟล์ส่งออก/นำเข้า */
import { CUSTOM_PROMPTS_MAX, parseCustomPrompts, type PromptPreset } from '@natta/shared';

// ใช้คีย์เดิมของเวอร์ชันก่อน เพื่อให้พร้อมท์ที่ร้านเคยบันทึกไว้ยังอยู่ครบ
const KEY = 'natta.prompts.v1';
const EVENT = 'natta-prompts-changed';

export function loadCustomPrompts(): PromptPreset[] {
  try {
    return parseCustomPrompts(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  } catch {
    return [];
  }
}

export function saveCustomPrompts(list: PromptPreset[]): void {
  localStorage.setItem(KEY, JSON.stringify(list.slice(0, CUSTOM_PROMPTS_MAX)));
  window.dispatchEvent(new Event(EVENT));
}

/** เพิ่มหรือแก้ (id เดิม = แก้) — ของใหม่ขึ้นหน้าสุด; คืน false ถ้าคลังเต็ม */
export function upsertCustomPrompt(p: PromptPreset): boolean {
  const list = loadCustomPrompts();
  const i = list.findIndex((x) => x.id === p.id);
  if (i >= 0) {
    list[i] = p;
    saveCustomPrompts(list);
    return true;
  }
  if (list.length >= CUSTOM_PROMPTS_MAX) return false;
  saveCustomPrompts([p, ...list]);
  return true;
}

export function removeCustomPrompt(id: string): void {
  saveCustomPrompts(loadCustomPrompts().filter((p) => p.id !== id));
}

export function onCustomPromptsChange(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}

export function newPromptId(): string {
  return `my-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
