import { useSyncExternalStore } from 'react';
import { useApp } from './store/app';
import type { EditorController } from './editor/EditorController';

const noop = () => () => {};

/** ติดตามการเปลี่ยนแปลงของแคนวาสในแท็บที่เปิดอยู่ (คืนค่า controller + เวอร์ชันล่าสุด) */
export function useEditor(): { ed: EditorController | null; v: number } {
  const ed = useApp((s) => s.tabs.find((t) => t.id === s.activeId)?.controller ?? null);
  const v = useSyncExternalStore(ed ? ed.subscribe : noop, ed ? ed.getVersion : () => 0);
  return { ed, v };
}

export function useActiveTab() {
  return useApp((s) => s.tabs.find((t) => t.id === s.activeId) ?? null);
}
