import { create } from 'zustand';
import type { DesignDocument, ProjectMeta, PublicUser } from '@natta/shared';
import { EditorController } from '../editor/EditorController';

export interface Tab {
  id: string;
  controller: EditorController;
  meta: ProjectMeta;
  /** path ไฟล์ .natta ในเครื่อง (Electron) */
  filePath: string | null;
  /** เวลาแก้ไขของงานบนคลาวด์ที่โหลดมา (กันบันทึกทับ) */
  cloudUpdatedAt: string | null;
  savedAt: number | null;
}

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error' | 'warning';
  text: string;
}

export type DialogName =
  | 'new'
  | 'export'
  | 'templates'
  | 'projects'
  | 'login'
  | 'settings'
  | 'users'
  | 'saveTemplate'
  | 'shortcuts'
  | 'about'
  | 'idPhoto'
  | 'upscale'
  | 'textReplace'
  | 'vectorize'
  | 'imposition'
  | 'batch'
  | 'stamp'
  | 'diecut'
  | 'restore'
  | 'library'
  | 'imageHub'
  | 'aiSign'
  | 'portrait'
  | 'menu'
  | 'prompts'
  | 'aiSettings'
  | null;

export type RightPanel = 'properties' | 'layers' | 'ai' | 'library' | 'job';

interface AppState {
  tabs: Tab[];
  activeId: string | null;
  user: PublicUser | null;
  dialog: DialogName;
  dialogProps: Record<string, unknown>;
  rightPanel: RightPanel;
  toasts: Toast[];
  busy: string | null;
  progress: { done: number; total: number; label: string } | null;
  /** พร้อมท์ที่ส่งมาจากคลังพร้อมท์ให้แถบ AI เติมลงช่อง (ใช้แล้วล้าง) */
  aiSeed: AiSeed | null;
  /** หน้าจอ Photo Lab (เต็มจอ) */
  photoLab: boolean;

  openTab(doc: DesignDocument, opts?: { meta?: Partial<ProjectMeta>; filePath?: string | null; cloudUpdatedAt?: string | null; fitText?: boolean }): Tab;
  closeTab(id: string): void;
  setActive(id: string): void;
  updateTab(id: string, patch: Partial<Omit<Tab, 'id' | 'controller'>>): void;
  setUser(u: PublicUser | null): void;
  openDialog(d: DialogName, props?: Record<string, unknown>): void;
  closeDialog(): void;
  setRightPanel(p: RightPanel): void;
  toast(kind: Toast['kind'], text: string): void;
  dismissToast(id: number): void;
  setBusy(label: string | null): void;
  setProgress(p: AppState['progress']): void;
  seedAi(seed: AiSeed | null): void;
  setPhotoLab(open: boolean): void;
}

export interface AiSeed {
  target: 'layout' | 'edit' | 'background';
  text: string;
  required: string[];
}

let toastId = 0;

export const DEFAULT_META: ProjectMeta = { jobNo: '', customerName: '', status: 'design', note: '', cloudId: null };

export const useApp = create<AppState>((set, get) => ({
  tabs: [],
  activeId: null,
  user: null,
  dialog: null,
  dialogProps: {},
  rightPanel: 'properties',
  toasts: [],
  busy: null,
  progress: null,
  aiSeed: null,
  photoLab: false,

  openTab(doc, opts = {}) {
    const controller = new EditorController(doc);
    controller.onWarning = (m) => get().toast('warning', m);
    const tab: Tab = {
      id: crypto.randomUUID(),
      controller,
      meta: { ...DEFAULT_META, ...opts.meta },
      filePath: opts.filePath ?? null,
      cloudUpdatedAt: opts.cloudUpdatedAt ?? null,
      savedAt: null,
    };
    if (opts.fitText) controller.pendingFitText = true;
    set((s) => ({ tabs: [...s.tabs, tab], activeId: tab.id }));
    return tab;
  },
  closeTab(id) {
    const tabs = get().tabs;
    const idx = tabs.findIndex((t) => t.id === id);
    if (idx < 0) return;
    tabs[idx]!.controller.unmount();
    const next = tabs.filter((t) => t.id !== id);
    const activeId = get().activeId === id ? (next[Math.min(idx, next.length - 1)]?.id ?? null) : get().activeId;
    set({ tabs: next, activeId });
  },
  setActive(id) {
    set({ activeId: id });
  },
  updateTab(id, patch) {
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  },
  setUser(u) {
    set({ user: u });
  },
  openDialog(d, props = {}) {
    set({ dialog: d, dialogProps: props });
  },
  closeDialog() {
    set({ dialog: null, dialogProps: {} });
  },
  setRightPanel(p) {
    set({ rightPanel: p });
  },
  seedAi(seed) {
    set(seed ? { aiSeed: seed, rightPanel: 'ai' } : { aiSeed: null });
  },
  setPhotoLab(open) {
    set({ photoLab: open });
  },
  toast(kind, text) {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, kind, text }] }));
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 4500);
  },
  dismissToast(id) {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  setBusy(label) {
    set({ busy: label });
  },
  setProgress(p) {
    set({ progress: p });
  },
}));

export function activeTab(): Tab | null {
  const s = useApp.getState();
  return s.tabs.find((t) => t.id === s.activeId) ?? null;
}

export function activeEditor(): EditorController | null {
  return activeTab()?.controller ?? null;
}

/** แสดงข้อผิดพลาดเป็นภาษาไทย */
export function reportError(e: unknown, prefix = '') {
  const msg = e instanceof Error ? e.message : String(e);
  console.error(e);
  useApp.getState().toast('error', prefix ? `${prefix}: ${msg}` : msg);
}

/** รันงานที่ใช้เวลานานพร้อมแสดงสถานะ */
export async function runBusy<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
  const s = useApp.getState();
  s.setBusy(label);
  try {
    return await fn();
  } catch (e) {
    reportError(e);
    return undefined;
  } finally {
    s.setBusy(null);
    s.setProgress(null);
  }
}
