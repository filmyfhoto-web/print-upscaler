import {
  type DesignDocument,
  type EmbeddedFont,
  type ProjectMeta,
  buildProjectFile,
  parseProjectFile,
  collectAssetRefs,
  walkLayers,
  parseDocument,
} from '@natta/shared';
import { assets } from './assets';
import { api } from './api';
import { bridge, downloadBlob, pickFile } from './platform';
import { fonts } from '../editor/fonts';
import { useApp, type Tab } from '../store/app';

/** แปลง src ของเลเยอร์ภาพตาม map id เก่า → ใหม่ */
export function remapAssets(doc: DesignDocument, map: Record<string, string>): DesignDocument {
  if (!Object.keys(map).length) return doc;
  const out = structuredClone(doc);
  for (const l of walkLayers(out.layers)) {
    if (l.type === 'image' && l.src.startsWith('asset:')) {
      const id = l.src.slice(6);
      if (map[id]) l.src = `asset:${map[id]}`;
    }
  }
  return out;
}

function bufToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function base64ToBuf(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** ฟอนต์ที่อัปโหลดเอง (ไม่ใช่ฟอนต์ที่มากับโปรแกรม) ที่เอกสารใช้ — ฝังไปกับไฟล์งาน */
function usedCustomFonts(doc: DesignDocument): EmbeddedFont[] {
  const used = new Set<string>();
  for (const l of walkLayers(doc.layers)) if (l.type === 'text') used.add(l.fontFamily.toLowerCase());
  return fonts
    .customFonts()
    .filter((f) => used.has(f.family.toLowerCase()))
    .map((f) => ({ family: f.family, weight: String(f.weight), style: f.style, mime: f.mime, data: bufToBase64(f.data) }));
}

export async function serializeProject(doc: DesignDocument, meta: ProjectMeta): Promise<string> {
  const embedded = await assets.embed(collectAssetRefs(doc));
  return JSON.stringify(buildProjectFile(doc, meta, embedded, usedCustomFonts(doc)));
}

/** เปิดไฟล์ .natta (ข้อความ JSON) */
export async function loadProjectText(text: string): Promise<{ doc: DesignDocument; meta: ProjectMeta }> {
  const pf = parseProjectFile(text);
  await assets.importEmbedded(pf.assets);
  for (const f of pf.fonts) await fonts.addCustom(f.family, base64ToBuf(f.data), Number(f.weight) || 400, f.style === 'italic' ? 'italic' : 'normal', f.mime);
  return { doc: pf.document, meta: pf.meta };
}

function fileBase(tab: Tab) {
  const d = tab.controller.doc;
  const parts = [tab.meta.jobNo, d.name].filter(Boolean).join(' ');
  return (parts || 'งานออกแบบ').replace(/[\\/:*?"<>|]+/g, '_');
}

/** บันทึกเป็นไฟล์ในเครื่อง */
export async function saveLocal(tab: Tab, saveAs = false): Promise<boolean> {
  const doc = tab.controller.getDocument();
  const text = await serializeProject(doc, tab.meta);
  if (bridge) {
    const p = await bridge.saveProject(text, `${fileBase(tab)}.natta`, saveAs ? null : tab.filePath);
    if (!p) return false;
    useApp.getState().updateTab(tab.id, { filePath: p, savedAt: Date.now() });
  } else {
    downloadBlob(new Blob([text], { type: 'application/json' }), `${fileBase(tab)}.natta`);
    useApp.getState().updateTab(tab.id, { savedAt: Date.now() });
  }
  tab.controller.dirty = false;
  await clearRecovery(tab.id);
  return true;
}

/** เปิดไฟล์งานในเครื่อง */
export async function openLocal(): Promise<void> {
  let text: string;
  let path: string | null = null;
  if (bridge) {
    const r = await bridge.openProject();
    if (!r) return;
    text = r.content;
    path = r.path;
  } else {
    const [f] = await pickFile('.natta,application/json');
    if (!f) return;
    text = await f.text();
  }
  const { doc, meta } = await loadProjectText(text);
  useApp.getState().openTab(doc, { meta, filePath: path });
}

export async function openLocalPath(path: string): Promise<void> {
  if (!bridge) return;
  const r = await bridge.openProjectPath(path);
  const { doc, meta } = await loadProjectText(r.content);
  useApp.getState().openTab(doc, { meta, filePath: r.path });
}

/** บันทึกขึ้นเซิร์ฟเวอร์ (สร้างงานใหม่ + เลขที่งาน หรืออัปเดตงานเดิม) */
export async function saveCloud(tab: Tab, opts: { autosave?: boolean; revisionNote?: string } = {}): Promise<boolean> {
  if (!api.loggedIn) throw new Error('กรุณาเข้าสู่ระบบก่อนบันทึกงานบนเซิร์ฟเวอร์');
  const ctl = tab.controller;
  let doc = ctl.getDocument();
  // ย้ายไฟล์ภาพในเครื่องขึ้นคลัง แล้วอัปเดตเอกสารให้อ้าง asset บนเซิร์ฟเวอร์
  const map = await assets.uploadLocal(collectAssetRefs(doc));
  if (Object.keys(map).length) {
    doc = remapAssets(doc, map);
    await ctl.replaceDocument(doc, { keepHistory: true });
  }
  const thumbnail = ctl.thumbnail(480);
  const st = useApp.getState();
  if (!tab.meta.cloudId) {
    const r = await api.createProject({ name: doc.name, customerName: tab.meta.customerName, status: tab.meta.status, note: tab.meta.note, document: doc, thumbnail });
    st.updateTab(tab.id, { meta: { ...tab.meta, cloudId: r.id, jobNo: r.jobNo }, savedAt: Date.now(), cloudUpdatedAt: new Date().toISOString() });
  } else {
    const r = await api.updateProject(tab.meta.cloudId, {
      name: doc.name,
      customerName: tab.meta.customerName,
      status: tab.meta.status,
      note: tab.meta.note,
      document: doc,
      thumbnail,
      autosave: !!opts.autosave,
      revisionNote: opts.revisionNote ?? '',
      baseUpdatedAt: tab.cloudUpdatedAt ?? undefined,
    });
    st.updateTab(tab.id, { savedAt: Date.now(), cloudUpdatedAt: r.updatedAt });
  }
  ctl.dirty = false;
  await clearRecovery(tab.id);
  return true;
}

export async function openCloud(id: string): Promise<void> {
  const { project: p } = await api.getProject(id);
  const doc = parseDocument(p.document);
  // ดึงไฟล์ภาพล่วงหน้า
  await Promise.all(collectAssetRefs(doc).map((a) => assets.load(a).catch(() => undefined)));
  await loadDocumentFonts(doc);
  useApp.getState().openTab(doc, {
    meta: { jobNo: p.jobNo, customerName: p.customerName, status: p.status as ProjectMeta['status'], note: p.note, cloudId: p.id },
    cloudUpdatedAt: p.updatedAt,
  });
}

/** โหลดฟอนต์จากคลังเซิร์ฟเวอร์ที่เอกสารใช้แต่ยังไม่มีในเครื่อง */
export async function loadDocumentFonts(doc: DesignDocument): Promise<string[]> {
  const need = new Set<string>();
  for (const l of walkLayers(doc.layers)) if (l.type === 'text' && !fonts.has(l.fontFamily)) need.add(l.fontFamily);
  if (!need.size || !api.loggedIn) return [...need];
  const lib = await api.listAssets('font').catch(() => []);
  for (const a of lib) {
    if (a.fontFamily && need.has(a.fontFamily)) {
      const info = await api.getAsset(a.id);
      const blob = await api.fetchAssetBlob(a.id);
      await fonts.addCustom(a.fontFamily, await blob.arrayBuffer(), info.fontWeight ?? 400, info.fontStyle === 'italic' ? 'italic' : 'normal', a.mime);
    }
  }
  return [...need].filter((f) => !fonts.has(f));
}

// --------------------------------------------------------------------------
// กู้คืนงานอัตโนมัติ (IndexedDB) — ป้องกันงานหายเมื่อโปรแกรมปิดผิดปกติ
// --------------------------------------------------------------------------
const DB = 'natta-recovery';

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('tabs');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function idbOp<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('tabs', mode);
    const req = fn(tx.objectStore('tabs'));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function writeRecovery(tab: Tab): Promise<void> {
  const text = await serializeProject(tab.controller.getDocument(), tab.meta);
  await idbOp('readwrite', (s) => s.put({ text, filePath: tab.filePath, savedAt: Date.now(), name: tab.controller.doc.name }, tab.id));
}

export async function clearRecovery(id: string): Promise<void> {
  await idbOp('readwrite', (s) => s.delete(id)).catch(() => undefined);
}

export async function listRecovery(): Promise<Array<{ key: string; name: string; savedAt: number; text: string; filePath: string | null }>> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const out: Array<{ key: string; name: string; savedAt: number; text: string; filePath: string | null }> = [];
    const req = db.transaction('tabs').objectStore('tabs').openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return resolve(out);
      out.push({ key: String(c.key), ...(c.value as { name: string; savedAt: number; text: string; filePath: string | null }) });
      c.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

/**
 * บันทึกอัตโนมัติ
 * - งานบนเซิร์ฟเวอร์: บันทึกขึ้นเซิร์ฟเวอร์ (สร้าง revision ทุก 10 นาที)
 * - งานที่มีไฟล์ในเครื่อง (Electron): บันทึกทับไฟล์
 * - ทุกงาน: เก็บสำเนากู้คืนใน IndexedDB
 */
export async function autosaveTab(tab: Tab): Promise<'cloud' | 'file' | 'recovery' | null> {
  if (!tab.controller.dirty || !tab.controller.canvas) return null;
  if (tab.meta.cloudId && api.loggedIn) {
    await saveCloud(tab, { autosave: true });
    return 'cloud';
  }
  if (tab.filePath && bridge) {
    const text = await serializeProject(tab.controller.getDocument(), tab.meta);
    await bridge.saveProject(text, '', tab.filePath);
    tab.controller.dirty = false;
    useApp.getState().updateTab(tab.id, { savedAt: Date.now() });
    await clearRecovery(tab.id);
    return 'file';
  }
  await writeRecovery(tab);
  return 'recovery';
}
