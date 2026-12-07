/** สไตล์ข้อความที่ผู้ใช้บันทึกเอง — เก็บในเครื่องนี้ (localStorage) ใช้ได้ทุกงาน */
import { parseSavedTextStyles, SAVED_TEXT_STYLES_MAX, type SavedTextStyle } from '@natta/shared';

const KEY = 'natta.textStyles';
const EVENT = 'natta-text-styles';

export function loadSavedStyles(): SavedTextStyle[] {
  try {
    return parseSavedTextStyles(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  } catch {
    return [];
  }
}

function store(list: SavedTextStyle[]) {
  localStorage.setItem(KEY, JSON.stringify(list.slice(0, SAVED_TEXT_STYLES_MAX)));
  window.dispatchEvent(new Event(EVENT));
}

/** เพิ่มไว้หน้าสุด (ชื่อซ้ำ = เขียนทับ) — คืน false ถ้าเต็ม */
export function addSavedStyle(s: SavedTextStyle): boolean {
  const list = loadSavedStyles().filter((x) => x.label !== s.label);
  if (list.length >= SAVED_TEXT_STYLES_MAX) return false;
  store([s, ...list]);
  return true;
}

export function removeSavedStyle(id: string) {
  store(loadSavedStyles().filter((x) => x.id !== id));
}

export function onSavedStylesChange(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
