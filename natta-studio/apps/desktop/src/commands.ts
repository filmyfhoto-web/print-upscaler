import { createEmptyDocument, newId, type DesignDocument } from '@natta/shared';
import { useApp, activeTab, activeEditor, reportError, runBusy } from './store/app';
import { saveLocal, saveCloud, openLocal } from './lib/project';
import { assets, type StoredAsset } from './lib/assets';
import { api } from './lib/api';
import { pickFile } from './lib/platform';

/** คำสั่งทั้งหมดของโปรแกรม (ใช้ร่วมกันระหว่างแถบเครื่องมือ เมนู และคีย์ลัด) */

export function newDocument(doc?: DesignDocument) {
  if (!doc) {
    useApp.getState().openDialog('new');
    return;
  }
  useApp.getState().openTab(doc);
}

export function quickNew() {
  useApp.getState().openTab(createEmptyDocument('งานใหม่', 2400, 1200, 100, 5));
}

export async function openFile() {
  try {
    await openLocal();
  } catch (e) {
    reportError(e, 'เปิดไฟล์ไม่สำเร็จ');
  }
}

export async function save(saveAs = false) {
  const tab = activeTab();
  if (!tab) return;
  await runBusy('กำลังบันทึก…', async () => {
    // งานบนเซิร์ฟเวอร์บันทึกขึ้นเซิร์ฟเวอร์ ส่วนงานในเครื่องบันทึกเป็นไฟล์ .natta
    if (tab.meta.cloudId && !saveAs) {
      await saveCloud(tab, { revisionNote: 'บันทึก' });
      useApp.getState().toast('success', 'บันทึกขึ้นเซิร์ฟเวอร์แล้ว');
    } else {
      const ok = await saveLocal(tab, saveAs);
      if (ok) useApp.getState().toast('success', 'บันทึกไฟล์งาน .natta แล้ว');
    }
  });
}

export async function saveToCloud() {
  const tab = activeTab();
  if (!tab) return;
  if (!api.loggedIn) {
    useApp.getState().openDialog('login', { then: 'saveCloud' });
    return;
  }
  await runBusy('กำลังบันทึกขึ้นเซิร์ฟเวอร์…', async () => {
    await saveCloud(tab, { revisionNote: 'บันทึก' });
    const t = activeTab();
    useApp.getState().toast('success', `บันทึกแล้ว เลขที่งาน ${t?.meta.jobNo ?? ''}`);
  });
}

export function exportDialog() {
  if (!activeTab()) return;
  useApp.getState().openDialog('export');
}

export async function undo() {
  await activeEditor()?.undo();
}
export async function redo() {
  await activeEditor()?.redo();
}

/** นำเข้ารูปภาพจากไฟล์ (หลายไฟล์) */
export async function importImages(files?: File[], role: 'photo' | 'logo' | 'graphic' = 'photo') {
  const ed = activeEditor();
  if (!ed) return;
  const list = files ?? (await pickFile('image/png,image/jpeg,image/webp,image/svg+xml', true));
  for (const f of list) {
    try {
      const a = await assets.addLocal(f, f.name);
      await ed.addImage(a, f.type === 'image/svg+xml' && role === 'photo' ? 'graphic' : role);
    } catch (e) {
      reportError(e, f.name);
    }
  }
}

export async function setBackgroundFromFile() {
  const ed = activeEditor();
  if (!ed) return;
  const [f] = await pickFile('image/png,image/jpeg,image/webp');
  if (!f) return;
  try {
    const a = await assets.addLocal(f, f.name);
    await ed.setBackgroundImage(a);
  } catch (e) {
    reportError(e);
  }
}

export const CLIP_MARK = '\u2063natta-layers:';

/** วางจากคลิปบอร์ด: รูปภาพจากระบบ หรือวัตถุที่คัดลอกในโปรแกรม */
export async function pasteFromSystem(e?: ClipboardEvent) {
  const ed = activeEditor();
  if (!ed) return;
  const items = e?.clipboardData?.items;
  if (items) {
    const files: File[] = [];
    for (const it of items) if (it.kind === 'file' && it.type.startsWith('image/')) {
      const f = it.getAsFile();
      if (f) files.push(new File([f], f.name || `วางภาพ.${f.type.split('/')[1]}`, { type: f.type }));
    }
    if (files.length) {
      await importImages(files);
      return;
    }
    const text = e?.clipboardData?.getData('text/plain');
    // ข้อความจากโปรแกรมอื่น → สร้างเลเยอร์ข้อความ (ถ้าเป็นเครื่องหมายของเราเองคือวางวัตถุที่คัดลอก)
    if (text && !text.startsWith(CLIP_MARK)) {
      await ed.addText(text);
      return;
    }
  }
  await ed.paste();
}

/**
 * เปิดรูปถ่ายเพื่อแต่งภาพ (Photo Studio): สร้างงานขนาดเท่ารูปจริงที่ 300 DPI แล้ววางรูปเต็มหน้า
 * เครื่องมือแต่งภาพอยู่ในแถบ "คุณสมบัติ" ของรูปที่เลือก
 */
export async function openPhotoForEditing(panel: 'properties' | 'ai' = 'properties') {
  const [f] = await pickFile('image/png,image/jpeg,image/webp');
  if (!f) return;
  await runBusy('กำลังเปิดรูป…', async () => {
    const a = await assets.addLocal(f, f.name);
    openAssetForEditing(a, f.name, { panel });
  });
}

/** เปิดภาพเป็นงานใหม่ขนาดเท่าภาพจริงที่ 300 DPI แล้วเลือกภาพนั้นไว้ — คืน id ของเลเยอร์ภาพ */
export function openAssetForEditing(
  a: StoredAsset,
  name: string,
  opt: { panel?: 'properties' | 'ai'; preserveOriginal?: boolean; role?: 'photo' | 'graphic' } = {},
): string {
  const dpi = 300;
  const W = Math.round((a.width / dpi) * 25.4 * 10) / 10;
  const H = Math.round((a.height / dpi) * 25.4 * 10) / 10;
  const doc = createEmptyDocument(name.replace(/\.[^.]+$/, '') || 'แต่งภาพ', W, H, dpi, 0);
  const layerId = newId('img');
  doc.layers.push({
    id: layerId,
    name,
    role: opt.role ?? 'photo',
    type: 'image',
    src: `asset:${a.id}`,
    naturalWidth: a.width,
    naturalHeight: a.height,
    crop: null,
    x: 0,
    y: 0,
    width: W,
    height: H,
    rotation: 0,
    opacity: 1,
    locked: false,
    visible: true,
    flipX: false,
    flipY: false,
    shadow: null,
    // รูปบุคคล: ค่าเริ่มต้นรักษาภาพต้นฉบับ (ปิด AI แก้เนื้อภาพ) — ผู้ใช้ปลดได้เองในแถบคุณสมบัติ
    preserveOriginal: opt.preserveOriginal ?? true,
    cornerRadius: 0,
    mask: 'none',
  });
  const tab = useApp.getState().openTab(doc);
  tab.controller.pendingSelect = [layerId];
  useApp.getState().setRightPanel(opt.panel ?? 'properties');
  return layerId;
}
