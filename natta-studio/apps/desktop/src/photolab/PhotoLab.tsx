import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BACKGROUND_MODES,
  BACKGROUND_SWATCHES,
  BUNDLED_THAI_FONTS,
  CHATGPT_URL,
  FACE_OPTIONS,
  FRAME_PRESETS,
  GRADIENT_BACKGROUNDS,
  LAB_ACCEPT,
  LAB_SIZES,
  LAB_TASKS,
  OUTFIT_CATEGORIES,
  OUTFIT_TEMPLATES,
  POSE_OPTIONS,
  RESTORE_OPTIONS,
  STUDIO_BACKGROUNDS,
  aiOnlySelections,
  applyTask,
  aspectLabel,
  buildPhotoLabBrief,
  labPx,
  normalizeSettings,
  printCheck,
  searchOutfits,
  toggleOption,
  type Capability,
  type DesignDocument,
  type Fill,
  type LabOption,
  type PhotoLabSettings,
  type PortraitAiTask,
} from '@natta/shared';
import { aiPortraitBlob } from '../lib/imagetools';
import { Modal } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { api } from '../lib/api';
import { assets } from '../lib/assets';
import { bridge, downloadBlob, pickFile, setJpegDpi, setPngDpi } from '../lib/platform';
import { buildZip } from '../lib/zip';
import { copyText } from '../lib/clipboard';
import { exportDocument, renderDocumentPng } from '../editor/export';
import { LAB_MAX_FILES, detectAlpha, exportOutfitLibrary, formatBytes, importOutfitLibrary, labDb, pullServerOutfits, labId, labOutName, loadLabSettings, readLabMeta, saveLabSettings, toLabBlob, type LabImageMeta, type StoredOutfit } from './labdata';
import { runLabPipeline } from './pipeline';

type Status = 'idle' | 'working' | 'done' | 'error';
interface LabItem {
  id: string;
  name: string;
  blob: Blob;
  url: string;
  meta: LabImageMeta;
  aiBlob: Blob | null;
  aiUrl: string | null;
  /** ใช้ภาพจาก ChatGPT เป็นภาพตั้งต้นแทนต้นฉบับ */
  useAi: boolean;
  status: Status;
  message?: string;
  result?: { doc: DesignDocument; preview: string; notes: string[]; version: number };
}

type View = 'before' | 'after' | 'compare' | 'ai';
const CAP_LABEL: Record<Capability, string> = { local: 'ทำในเครื่อง', ai: 'บรีฟ AI', rule: 'บังคับใช้' };
const STATUS_LABEL: Record<Status, string> = { idle: 'รอประมวลผล', working: 'กำลังทำ…', done: 'เสร็จแล้ว', error: 'ผิดพลาด' };
const DPI_CHOICES = [150, 200, 300, 400, 600];

function fillCss(f: Fill): string {
  if (typeof f === 'string') return f;
  const stops = f.stops.map((s) => `${s.color} ${Math.round(s.offset * 100)}%`).join(', ');
  return f.type === 'radial' ? `radial-gradient(circle, ${stops})` : `linear-gradient(${180 - (f.angle ?? 90)}deg, ${stops})`;
}


// ───────────── ส่วนประกอบย่อย ─────────────

function Acc(props: { id: string; num: string; title: string; open: boolean; onToggle: (id: string) => void; badge?: ReactNode; children: ReactNode }) {
  return (
    <section className={`pl-acc${props.open ? ' open' : ''}`} data-sec={props.id}>
      <button className="pl-acc-head" aria-expanded={props.open} onClick={() => props.onToggle(props.id)}>
        <span className="pl-acc-num">{props.num}</span>
        <span className="pl-acc-title">{props.title}</span>
        {props.badge && <span className="pl-acc-badge">{props.badge}</span>}
        <svg className="pl-chev" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {props.open && <div className="pl-acc-body">{props.children}</div>}
    </section>
  );
}

function OptionList(props: { options: LabOption[]; value: string[]; onToggle: (id: string) => void }) {
  return (
    <div className="pl-opts">
      {props.options.map((o) => {
        const on = props.value.includes(o.id);
        return (
          <button key={o.id} className={`pl-opt${on ? ' on' : ''}`} aria-pressed={on} title={o.note ?? o.brief} onClick={() => props.onToggle(o.id)} disabled={o.how === 'rule' && on}>
            <span className="pl-check" aria-hidden="true">{on ? '✓' : ''}</span>
            <span className="pl-opt-label">{o.label}</span>
            <span className={`pl-cap ${o.how}`}>{CAP_LABEL[o.how]}</span>
            {o.note && <span className="pl-opt-note">{o.note}</span>}
          </button>
        );
      })}
    </div>
  );
}

function Icon(props: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={props.size ?? 18} height={props.size ?? 18} aria-hidden="true" className="pl-ico">
      <path d={props.d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
const I = {
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  sparkle: 'M12 3l1.8 4.6L18 9.4l-4.2 1.8L12 16l-1.8-4.8L6 9.4l4.2-1.8zM19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  sign: 'M3 6h18v10H3zM8 20h8M12 16v4',
  scissors: 'M6 9a3 3 0 100-6 3 3 0 000 6zM6 21a3 3 0 100-6 3 3 0 000 6zM20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12',
  vector: 'M4 20l6-16 4 10 6-6M4 20h4M18 8h4',
  template: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  history: 'M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5M12 7v5l3 2',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
  upload: 'M12 16V4M7 9l5-5 5 5M4 16v4h16v-4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  swap: 'M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  fit: 'M9 3H3v6M15 3h6v6M9 21H3v-6M15 21h6v-6',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  image: 'M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5M15 9.5a1.5 1.5 0 100-.01',
  download: 'M12 4v12M7 11l5 5 5-5M4 20h16',
  edit: 'M4 20h4L20 8l-4-4L4 16zM14 6l4 4',
  play: 'M7 4l13 8-13 8z',
  stop: 'M6 6h12v12H6z',
};

// ───────────── หน้าจอหลัก ─────────────

export function PhotoLab() {
  const close = () => useApp.getState().setPhotoLab(false);
  const openDialog = useApp((s) => s.openDialog);
  const toast = useApp((s) => s.toast);
  const user = useApp((s) => s.user);

  const [s, setRaw] = useState<PhotoLabSettings>(loadLabSettings);
  const [version, setVersion] = useState(0);
  const set = useCallback((fn: (s: PhotoLabSettings) => PhotoLabSettings) => {
    setRaw((cur) => normalizeSettings(fn(cur)));
    setVersion((v) => v + 1);
  }, []);
  useEffect(() => saveLabSettings(s), [s]);

  const [items, setItems] = useState<LabItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [view, setView] = useState<View>('before');
  const [zoom, setZoom] = useState(1);
  const [open, setOpen] = useState<Set<string>>(() => new Set(['tasks']));
  const [outfitCat, setOutfitCat] = useState<string | null>(null);
  const [outfitQ, setOutfitQ] = useState('');
  const [briefOpen, setBriefOpen] = useState(false);
  const [briefText, setBriefText] = useState('');
  const [batchRunning, setBatchRunning] = useState(false);
  const [exportFmt, setExportFmt] = useState<'jpg' | 'png' | 'pdf'>('jpg');
  const [dragOver, setDragOver] = useState(false);
  const [restored, setRestored] = useState(false);
  const [aiConsent, setAiConsent] = useState(false);
  const [aiBusy, setAiBusy] = useState('');
  const stopRef = useRef(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const active = items.find((i) => i.id === activeId) ?? null;
  const patch = (id: string, p: Partial<LabItem>) => setItems((cur) => cur.map((i) => (i.id === id ? { ...i, ...p } : i)));
  const toggleSec = (id: string) =>
    setOpen((cur) => {
      const n = new Set(cur);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const openSec = (id: string) => {
    setOpen((cur) => new Set(cur).add(id));
    setTimeout(() => document.querySelector(`.photolab [data-sec="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  };

  // ปิด Photo Lab อัตโนมัติเมื่อเปิดงานในหน้าออกแบบ (เช่น เลือกแม่แบบ / เปิดงาน)
  const tabCount = useApp((st) => st.tabs.length);
  const firstTabs = useRef(tabCount);
  useEffect(() => {
    if (tabCount > firstTabs.current) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabCount]);

  // ───── กู้งานเดิมจากเครื่อง ─────
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const saved = await labDb.listItems();
        const out: LabItem[] = [];
        for (const it of saved) {
          try {
            const meta = await readLabMeta(it.blob);
            out.push({ id: it.id, name: it.name, blob: it.blob, url: URL.createObjectURL(it.blob), meta, aiBlob: it.aiBlob, aiUrl: it.aiBlob ? URL.createObjectURL(it.aiBlob) : null, useAi: false, status: 'idle' });
          } catch {
            void labDb.deleteItem(it.id);
          }
        }
        // ไฟล์ที่ร้านอัปโหลด (ฉาก/ชุด/กรอบ)
        const cur = loadLabSettings();
        const refs: Array<[string | null, (p: PhotoLabSettings) => PhotoLabSettings]> = [
          [cur.background.customAssetId, (p) => ({ ...p, background: { ...p.background, customAssetId: null, mode: p.background.mode === 'custom' ? 'keep' : p.background.mode } })],
          [cur.outfit.startsWith('custom:') ? cur.outfit.slice(7) : null, (p) => ({ ...p, outfit: 'keep' })],
          [cur.frame.customFrameAssetId, (p) => ({ ...p, frame: { ...p.frame, customFrameAssetId: null } })],
        ];
        for (const [id, clear] of refs) {
          if (!id) continue;
          const b = await labDb.getBlob(id).catch(() => undefined);
          if (b) await assets.addLocal(b.blob, b.name, b.id).catch(() => set(clear));
          else set(clear);
        }
        if (cancelled) return;
        setItems(out);
        setActiveId(out[0]?.id ?? null);
      } catch (e) {
        console.warn('photolab restore', e);
      } finally {
        if (!cancelled) setRestored(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [set]);

  // ───── เพิ่มภาพ ─────
  const addFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      const room = LAB_MAX_FILES - itemsRef.current.length;
      if (room <= 0) return toast('warning', `เพิ่มได้สูงสุด ${LAB_MAX_FILES} ภาพต่อครั้ง — ลบภาพที่เสร็จแล้วก่อน`);
      const added: LabItem[] = [];
      for (const f of files.slice(0, room)) {
        try {
          const { blob, name } = await toLabBlob(f);
          const meta = await readLabMeta(blob);
          const id = labId();
          added.push({ id, name, blob, url: URL.createObjectURL(blob), meta, aiBlob: null, aiUrl: null, useAi: false, status: 'idle' });
          await labDb.putItem({ id, name, blob, aiBlob: null, addedAt: Date.now() + added.length }).catch(() => toast('warning', 'บันทึกภาพในเครื่องไม่สำเร็จ (พื้นที่อาจเต็ม) — ภาพยังใช้งานได้จนปิดโปรแกรม'));
        } catch (e) {
          reportError(e);
        }
      }
      if (files.length > room) toast('warning', `เพิ่มได้อีก ${room} ภาพ — ข้าม ${files.length - room} ภาพ`);
      if (!added.length) return;
      setItems((cur) => [...cur, ...added]);
      setActiveId(added[0]!.id);
      setView('before');
      setZoom(1);
    },
    [toast],
  );

  const replaceActive = async () => {
    if (!active) return;
    const [f] = await pickFile(LAB_ACCEPT);
    if (!f) return;
    try {
      const { blob, name } = await toLabBlob(f);
      const meta = await readLabMeta(blob);
      URL.revokeObjectURL(active.url);
      patch(active.id, { name, blob, url: URL.createObjectURL(blob), meta, status: 'idle', result: undefined, message: undefined, aiBlob: null, aiUrl: null, useAi: false });
      await labDb.putItem({ id: active.id, name, blob, aiBlob: null, addedAt: Date.now() });
      setView('before');
    } catch (e) {
      reportError(e);
    }
  };

  const removeItem = async (id: string) => {
    const it = items.find((i) => i.id === id);
    if (!it) return;
    URL.revokeObjectURL(it.url);
    if (it.aiUrl) URL.revokeObjectURL(it.aiUrl);
    const rest = items.filter((i) => i.id !== id);
    setItems(rest);
    if (activeId === id) setActiveId(rest[0]?.id ?? null);
    await labDb.deleteItem(id).catch(() => undefined);
  };

  // วางภาพจากคลิปบอร์ด (Ctrl/Cmd+V)
  const briefOpenRef = useRef(briefOpen);
  briefOpenRef.current = briefOpen;
  const attachAiRef = useRef<(f: File) => void>(() => {});
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (!files.length) return;
      e.preventDefault();
      if (briefOpenRef.current) attachAiRef.current(files[0]!);
      else if (!document.querySelector('.modal-backdrop')) void addFiles(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFiles]);

  // ───── ไฟล์ที่ร้านอัปโหลด (ฉาก / ชุด / กรอบ) ─────
  const uploadShopAsset = async (label: string): Promise<string | null> => {
    const [f] = await pickFile('image/png,image/jpeg,image/webp');
    if (!f) return null;
    try {
      const { blob, name } = await toLabBlob(f);
      const id = `local_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      await assets.addLocal(blob, name, id);
      await labDb.putBlob({ id, name, blob }).catch(() => toast('warning', `บันทึก${label}ในเครื่องไม่สำเร็จ — ใช้ได้จนปิดโปรแกรม`));
      return id;
    } catch (e) {
      reportError(e);
      return null;
    }
  };
  const [shopThumbs, setShopThumbs] = useState<Record<string, string>>({});
  useEffect(() => {
    const ids = [s.background.customAssetId, s.outfit.startsWith('custom:') ? s.outfit.slice(7) : null, s.frame.customFrameAssetId].filter((x): x is string => !!x && !shopThumbs[x]);
    for (const id of ids)
      void assets
        .load(id)
        .then((a) => setShopThumbs((m) => ({ ...m, [id]: a.url })))
        .catch(() => undefined);
  }, [s.background.customAssetId, s.outfit, s.frame.customFrameAssetId, shopThumbs, restored]);

  // ───── คลังชุดภาพจริงของร้าน (เก็บในเครื่อง IndexedDB) ─────
  const [shopOutfits, setShopOutfits] = useState<Array<StoredOutfit & { url: string; blob: Blob; name: string }>>([]);
  useEffect(() => {
    let cancelled = false;
    const made: string[] = [];
    void (async () => {
      try {
        const list = await labDb.listOutfits();
        const out: Array<StoredOutfit & { url: string; blob: Blob; name: string }> = [];
        for (const o of list) {
          const b = await labDb.getBlob(o.id).catch(() => undefined);
          if (!b) continue;
          const url = URL.createObjectURL(b.blob);
          made.push(url);
          out.push({ ...o, url, blob: b.blob, name: b.name });
        }
        if (!cancelled) setShopOutfits(out);
      } catch (e) {
        console.warn('outfits', e);
      }
    })();
    return () => {
      cancelled = true;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);
  const selectedOutfit = s.outfit.startsWith('custom:') ? shopOutfits.find((o) => o.id === s.outfit.slice(7)) : undefined;

  const selectShopOutfit = async (o: (typeof shopOutfits)[number]) => {
    try {
      await assets.load(o.id).catch(() => assets.addLocal(o.blob, o.name, o.id));
      set((p) => ({ ...p, outfit: `custom:${o.id}` }));
    } catch (e) {
      reportError(e, 'เลือกชุดไม่สำเร็จ');
    }
  };
  /** เพิ่มภาพชุดจริง: จากช่องรายการชุด (ชื่อ/หมวดตามช่อง) หรือชุดอื่น ๆ ของร้าน (ชื่อจากชื่อไฟล์) */
  const addShopOutfits = async (slot: { category: string; label: string; templateId: string } | null) => {
    const files = await pickFile('image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif', !slot);
    if (!files.length) return;
    const added: Array<StoredOutfit & { url: string; blob: Blob; name: string }> = [];
    for (const f of files.slice(0, 20)) {
      try {
        const { blob, name } = await toLabBlob(f);
        const id = `local_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        const hasAlpha = await detectAlpha(blob).catch(() => false);
        const meta: StoredOutfit = {
          id,
          category: slot?.category ?? (outfitCat && outfitCat !== 'keep' ? outfitCat : 'custom'),
          label: slot?.label ?? name.replace(/\.[a-z0-9]+$/i, '').slice(0, 80),
          templateId: slot?.templateId ?? null,
          hasAlpha,
          addedAt: Date.now() + added.length,
        };
        await labDb.putBlob({ id, name, blob });
        await labDb.putOutfit(meta);
        await assets.addLocal(blob, name, id);
        added.push({ ...meta, url: URL.createObjectURL(blob), blob, name });
      } catch (e) {
        reportError(e, `เพิ่มภาพชุด ${f.name} ไม่สำเร็จ`);
      }
    }
    if (!added.length) return;
    setShopOutfits((xs) => [...xs, ...added]);
    set((p) => ({ ...p, outfit: `custom:${added[0]!.id}` }));
    toast(
      'success',
      added.some((o) => !o.hasAlpha)
        ? `เพิ่มภาพชุดจริง ${added.length} ภาพ — ภาพที่มีพื้นหลังใช้เป็นภาพอ้างอิงให้ ChatGPT เปลี่ยนชุด (PNG พื้นโปร่งใสจึงวางทับในเครื่องได้)`
        : `เพิ่มภาพชุดจริง ${added.length} ภาพ (พื้นโปร่งใส วางทับในเครื่องได้)`,
    );
  };
  const removeShopOutfit = async (o: (typeof shopOutfits)[number]) => {
    if (!window.confirm(`ลบภาพชุด "${o.label}" ออกจากคลังของร้าน?`)) return;
    await labDb.deleteOutfit(o.id).catch((e) => reportError(e));
    URL.revokeObjectURL(o.url);
    setShopOutfits((xs) => xs.filter((x) => x.id !== o.id));
    if (s.outfit === `custom:${o.id}`) set((p) => ({ ...p, outfit: 'keep' }));
  };
  const renameShopOutfit = (o: (typeof shopOutfits)[number], label: string) => {
    const clean = label.trim().slice(0, 80);
    if (!clean || clean === o.label) return;
    const { url: _u, blob: _b, name: _n, ...meta } = o;
    void labDb.putOutfit({ ...meta, label: clean }).catch((e) => reportError(e));
    setShopOutfits((xs) => xs.map((x) => (x.id === o.id ? { ...x, label: clean } : x)));
  };
  const exportOutfits = async () => {
    try {
      const { blob, count } = await exportOutfitLibrary();
      if (!count) return toast('info', 'ยังไม่มีภาพชุดในคลังของร้าน');
      downloadBlob(blob, `natta-outfits-${count}.json`);
      toast('success', `ส่งออกคลังชุด ${count} ภาพ — นำไฟล์ไป "นำเข้า" ในเครื่องอื่นได้`);
    } catch (e) {
      reportError(e, 'ส่งออกคลังชุดไม่สำเร็จ');
    }
  };
  const importOutfits = (from: 'file' | 'server') => async () => {
    let n = 0;
    try {
      if (from === 'server') {
        n = await pullServerOutfits(await api.listAssets('outfit'), (id) => api.fetchAssetBlob(id));
      } else {
        const [f] = await pickFile('.json,application/json');
        if (!f) return;
        n = await importOutfitLibrary(f);
      }
      const list = await labDb.listOutfits();
      const have = new Set(shopOutfits.map((o) => o.id));
      const add: typeof shopOutfits = [];
      for (const o of list) {
        if (have.has(o.id)) continue;
        const b = await labDb.getBlob(o.id);
        if (b) add.push({ ...o, url: URL.createObjectURL(b.blob), blob: b.blob, name: b.name });
      }
      setShopOutfits((xs) => [...xs, ...add]);
      toast(n ? 'success' : 'warning', n ? `นำเข้าภาพชุด ${n} ภาพ` : from === 'server' ? 'ไม่มีภาพชุดใหม่บนเซิร์ฟเวอร์' : 'ไม่พบภาพชุดที่ใช้ได้ในไฟล์');
    } catch (e) {
      reportError(e, 'นำเข้าคลังชุดไม่สำเร็จ');
    }
  };

  // ───── ประมวลผล ─────
  const processOne = async (it: LabItem): Promise<boolean> => {
    patch(it.id, { status: 'working', message: 'เริ่มประมวลผล…' });
    try {
      const source = it.useAi && it.aiBlob ? it.aiBlob : it.blob;
      const r = await runLabPipeline({ name: labOutName(it.name), source, settings: s, usingAi: source === it.aiBlob, onStep: (m) => patch(it.id, { message: m }) });
      const old = itemsRef.current.find((x) => x.id === it.id)?.result?.preview;
      if (old) URL.revokeObjectURL(old);
      patch(it.id, { status: 'done', message: r.notes.join(' · ') || undefined, result: { doc: r.doc, preview: r.preview, notes: r.notes, version } });
      return true;
    } catch (e) {
      patch(it.id, { status: 'error', message: (e as Error).message });
      return false;
    }
  };
  const processActive = async () => {
    if (!active) return toast('info', 'เพิ่มภาพก่อน แล้วกด "ประมวลผลภาพ"');
    if (await processOne(active)) setView('after');
    else reportError(new Error(itemsRef.current.find((x) => x.id === active.id)?.message ?? 'ประมวลผลไม่สำเร็จ'), 'ประมวลผลไม่สำเร็จ');
  };
  const processAll = async () => {
    const todo = items.filter((i) => i.status !== 'done' || i.result?.version !== version);
    if (!todo.length) return toast('info', items.length ? 'ทุกภาพประมวลผลด้วยค่าปัจจุบันแล้ว' : 'เพิ่มภาพก่อน');
    stopRef.current = false;
    setBatchRunning(true);
    let ok = 0;
    for (const it of todo) {
      if (stopRef.current) break;
      if (await processOne(it)) ok++;
    }
    setBatchRunning(false);
    toast(ok === todo.length ? 'success' : 'warning', `ประมวลผลสำเร็จ ${ok}/${todo.length} ภาพ${stopRef.current ? ' (หยุดกลางคัน)' : ''}`);
  };

  // ───── ส่งออก ─────
  const transparent = s.background.mode === 'transparent';
  const exportActive = async () => {
    const r = active?.result;
    if (!active || !r) return toast('info', 'ประมวลผลภาพก่อน แล้วจึงส่งออก');
    if (r.version !== version) toast('warning', 'การตั้งค่าเปลี่ยนหลังประมวลผล — ไฟล์ที่ส่งออกยังเป็นผลจากค่าเดิม (กดประมวลผลใหม่ถ้าต้องการค่าล่าสุด)');
    if (transparent && exportFmt !== 'png') toast('info', `${exportFmt.toUpperCase()} ไม่รองรับพื้นโปร่งใส — ใช้พื้นขาว (เลือก PNG ถ้าต้องการพื้นโปร่งใส)`);
    try {
      useApp.getState().setBusy('กำลังส่งออก…');
      const res = await exportDocument(r.doc, {
        format: exportFmt,
        dpi: s.dpi,
        includeBleed: false,
        transparent: transparent && exportFmt === 'png',
        colorMode: 'rgb',
        jpegQuality: 92,
        cropMarks: false,
        fileName: labOutName(active.name),
        onProgress: (d, t, label) => useApp.getState().setProgress({ done: d, total: t, label }),
      });
      if (res) toast('success', `ส่งออกแล้ว ${res.width ? `${res.width} × ${res.height} px ` : ''}${s.dpi} DPI (RGB)${res.path ? ` — ${res.path}` : ''} · ต้นฉบับไม่ถูกแก้ไข`);
    } catch (e) {
      reportError(e, 'ส่งออกไม่สำเร็จ');
    } finally {
      useApp.getState().setBusy(null);
      useApp.getState().setProgress(null);
    }
  };
  const exportAll = async () => {
    const done = items.filter((i) => i.result);
    if (!done.length) return toast('info', 'ยังไม่มีภาพที่ประมวลผลเสร็จ');
    const fmt = exportFmt === 'pdf' ? 'jpg' : exportFmt;
    if (exportFmt === 'pdf') toast('info', 'ส่งออกหลายภาพรองรับ JPG/PNG — ใช้ JPG แทน PDF (PDF ส่งออกได้ทีละภาพ)');
    let dir: string | null = null;
    if (bridge) {
      dir = await bridge.chooseFolder();
      if (!dir) return;
    }
    const files: Array<{ name: string; data: Uint8Array }> = [];
    const used = new Set<string>();
    try {
      for (let n = 0; n < done.length; n++) {
        const it = done[n]!;
        useApp.getState().setProgress({ done: n, total: done.length, label: `ส่งออก ${it.name}` });
        const png = await renderDocumentPng(it.result!.doc, s.dpi, false, undefined, transparent && fmt === 'png');
        let blob: Blob;
        if (fmt === 'png') blob = await setPngDpi(png.blob, s.dpi);
        else {
          const bmp = await createImageBitmap(png.blob);
          const c = document.createElement('canvas');
          c.width = bmp.width;
          c.height = bmp.height;
          const g = c.getContext('2d')!;
          g.fillStyle = '#FFFFFF';
          g.fillRect(0, 0, c.width, c.height);
          g.drawImage(bmp, 0, 0);
          bmp.close();
          const jpg = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('เข้ารหัส JPG ไม่สำเร็จ'))), 'image/jpeg', 0.92));
          blob = await setJpegDpi(jpg, s.dpi);
        }
        let name = `${labOutName(it.name)}.${fmt}`;
        for (let k = 2; used.has(name.toLowerCase()); k++) name = `${labOutName(it.name)}-${k}.${fmt}`;
        used.add(name.toLowerCase());
        if (bridge && dir) await bridge.writeFileInFolder(dir, name, await blob.arrayBuffer());
        else files.push({ name, data: new Uint8Array(await blob.arrayBuffer()) });
      }
      if (!bridge) downloadBlob(new Blob([buildZip(files)], { type: 'application/zip' }), `natta-photolab-${files.length}-images.zip`);
      toast('success', `ส่งออก ${done.length} ภาพ (${fmt.toUpperCase()} ${s.dpi} DPI)${dir ? ` ไปที่ ${dir}` : ' เป็นไฟล์ ZIP'}`);
    } catch (e) {
      reportError(e, 'ส่งออกไม่สำเร็จ');
    } finally {
      useApp.getState().setProgress(null);
    }
  };
  const openInEditor = () => {
    const r = active?.result;
    if (!r) return toast('info', 'ประมวลผลภาพก่อน แล้วจึงเปิดในหน้าออกแบบ');
    useApp.getState().openTab(structuredClone(r.doc));
    toast('info', 'เปิดในหน้าออกแบบแล้ว — ลากปรับตำแหน่ง/ข้อความได้ ภาพบุคคลถูกล็อกไม่ให้ AI สร้างใหม่');
  };

  // ───── บรีฟ AI (ChatGPT Assisted Mode) ─────
  const openBrief = () => {
    setBriefText(buildPhotoLabBrief(s, active ? { width: active.meta.width, height: active.meta.height, isGrayscale: active.meta.isGrayscale } : null, { outfitLabel: selectedOutfit?.label }));
    setBriefOpen(true);
  };
  const attachAi = async (f?: File) => {
    if (!active) return toast('info', 'เลือกภาพต้นฉบับก่อน แล้วจึงแนบผลจาก ChatGPT');
    const file = f ?? (await pickFile('image/png,image/jpeg,image/webp,image/heic,.heic'))[0];
    if (!file) return;
    try {
      const { blob } = await toLabBlob(file);
      await readLabMeta(blob);
      if (active.aiUrl) URL.revokeObjectURL(active.aiUrl);
      patch(active.id, { aiBlob: blob, aiUrl: URL.createObjectURL(blob), useAi: false });
      await labDb.putItem({ id: active.id, name: active.name, blob: active.blob, aiBlob: blob, addedAt: Date.now() });
      setView('ai');
      toast('info', 'แนบภาพจาก ChatGPT แล้ว — ตรวจใบหน้าเทียบต้นฉบับก่อนใช้งาน');
    } catch (e) {
      reportError(e);
    }
  };
  attachAiRef.current = (f) => void attachAi(f);

  // ───── AI ในโปรแกรม (ใช้ API Key ของร้านที่เซิร์ฟเวอร์) — ใบหน้าเป็นพิกเซลเดิมเสมอ ─────
  const customOutfitId = s.outfit.startsWith('custom:') ? s.outfit.slice(7) : null;
  const builtinOutfit = !customOutfitId && s.outfit !== 'keep' ? s.outfit : null;
  const inAppTasks: Array<{ task: PortraitAiTask; label: string }> = [
    ...(s.restore.includes('colorize') ? [{ task: 'colorize' as const, label: 'ลงสีภาพขาวดำ' }] : []),
    ...((builtinOutfit || (selectedOutfit && !selectedOutfit.hasAlpha)) ? [{ task: 'outfit' as const, label: `เปลี่ยนเป็น${selectedOutfit?.label ?? OUTFIT_TEMPLATES.find((o) => o.id === builtinOutfit)?.label ?? 'ชุดที่เลือก'}` }] : []),
  ];
  const runInAppAi = async () => {
    if (!active) return toast('info', 'เลือกภาพก่อน');
    if (!aiConsent) return toast('info', 'ติ๊ก "ยินยอมส่งรูปนี้ให้ AI" ก่อน');
    const notes: string[] = [];
    try {
      let work: Blob = active.blob;
      for (const t of inAppTasks) {
        setAiBusy(`AI กำลัง${t.label}…`);
        const r = await aiPortraitBlob(work, active.name, {
          task: t.task,
          outfitId: t.task === 'outfit' ? builtinOutfit ?? selectedOutfit?.templateId ?? undefined : undefined,
          outfitBlob: t.task === 'outfit' && selectedOutfit && !selectedOutfit.hasAlpha ? selectedOutfit.blob : null,
          extra: t.task === 'outfit' && selectedOutfit && !selectedOutfit.hasAlpha ? `ชุดจริงของร้าน: ${selectedOutfit.label}` : undefined,
          sendPhotosToAi: true,
        });
        work = r.blob;
        notes.push(...r.notes);
      }
      if (active.aiUrl) URL.revokeObjectURL(active.aiUrl);
      patch(active.id, { aiBlob: work, aiUrl: URL.createObjectURL(work), useAi: true, status: 'idle', result: undefined });
      await labDb.putItem({ id: active.id, name: active.name, blob: active.blob, aiBlob: work, addedAt: Date.now() });
      setView('ai');
      toast('success', `AI ทำเสร็จแล้ว — ${notes[0] ?? 'ตรวจผลเทียบต้นฉบับก่อนใช้'} · กด "ประมวลผลภาพ" เพื่อใส่ฉาก/กรอบ/ขนาดต่อ`);
    } catch (e) {
      reportError(e, 'AI ทำไม่สำเร็จ');
    } finally {
      setAiBusy('');
    }
  };

  // ───── ข้อมูลที่แสดง ─────
  const aiOnly = useMemo(() => [...aiOnlySelections(s), ...(selectedOutfit && !selectedOutfit.hasAlpha ? [`เปลี่ยนเป็นชุดจริง "${selectedOutfit.label}"`] : [])], [s, selectedOutfit]);
  const outPx = { w: labPx(s.size.widthMm, s.dpi), h: labPx(s.size.heightMm, s.dpi) };
  const srcMeta = active ? (active.useAi && active.aiBlob ? null : active.meta) : null;
  const check = active ? printCheck(active.meta.width, active.meta.height, s.size, s.dpi) : null;
  const outfits = useMemo(() => searchOutfits(outfitQ, outfitCat).filter((o) => o.id !== 'keep'), [outfitQ, outfitCat]);
  const shownShopOutfits = useMemo(() => {
    const words = outfitQ.toLowerCase().split(/\s+/).filter(Boolean);
    return shopOutfits.filter((o) => (outfitCat === null || o.category === outfitCat) && words.every((w) => o.label.toLowerCase().includes(w)));
  }, [shopOutfits, outfitQ, outfitCat]);
  const photoTemplates = useMemo(() => new Set(shopOutfits.map((o) => o.templateId).filter(Boolean)), [shopOutfits]);
  const mode = bridge ? 'local' : api.loggedIn ? 'server' : 'offline';
  const stale = !!active?.result && active.result.version !== version;
  const doneCount = items.filter((i) => i.status === 'done').length;

  // ───── มุมมองภาพ ─────
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ w: 600, h: 400 });
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [active?.id]);
  const shownUrl = view === 'after' ? active?.result?.preview : view === 'ai' ? active?.aiUrl : active?.url;
  const [shownNat, setShownNat] = useState({ w: 1, h: 1 });
  const fitK = Math.min((stageSize.w - 24) / shownNat.w, (stageSize.h - 24) / shownNat.h, 4);
  const imgStyle = { width: Math.max(1, shownNat.w * fitK * zoom), height: Math.max(1, shownNat.h * fitK * zoom) };

  const navItems: Array<{ id: string; label: string; icon: string; run: () => void; on?: boolean }> = [
    { id: 'lab', label: 'แต่งภาพ AI', icon: I.sparkle, run: () => openSec('tasks'), on: true },
    {
      id: 'upscale',
      label: 'ขยายภาพ',
      icon: I.expand,
      run: async () => {
        if (!active) return openDialog('upscale');
        try {
          const a = await assets.addLocal(active.blob, active.name);
          openDialog('upscale', { assetId: a.id });
        } catch (e) {
          reportError(e);
        }
      },
    },
    { id: 'sign', label: 'ออกแบบป้าย', icon: I.sign, run: () => openDialog('aiSign') },
    {
      id: 'cutout',
      label: 'ตัดฉากหลัง',
      icon: I.scissors,
      run: () => {
        set((p) => ({ ...p, task: null, background: { ...p.background, mode: 'transparent' }, pose: ['keep'], frame: { ...p.frame, frameId: null, customFrameAssetId: null, flowers: false, lines: [] } }));
        setExportFmt('png');
        openSec('bg');
        toast('info', 'ตั้งค่าเป็น "ตัดฉากหลัง → PNG พื้นโปร่งใส" แล้ว — กด "ประมวลผลภาพ"');
      },
    },
    {
      id: 'vector',
      label: 'แปลงเวกเตอร์',
      icon: I.vector,
      run: async () => {
        if (!active) return openDialog('vectorize');
        try {
          const a = await assets.addLocal(active.blob, active.name);
          openDialog('vectorize', { assetId: a.id });
        } catch (e) {
          reportError(e);
        }
      },
    },
    { id: 'templates', label: 'คลังแม่แบบ', icon: I.template, run: () => openDialog('templates') },
    { id: 'history', label: 'ประวัติงาน', icon: I.history, run: () => openDialog(api.loggedIn ? 'projects' : 'login', { then: 'projects' }) },
    { id: 'settings', label: 'ตั้งค่าโปรแกรม', icon: I.settings, run: () => openDialog('settings') },
  ];

  const swatchOn = (c: string) => s.background.mode === 'solid' && s.background.color.toUpperCase() === c.toUpperCase();
  const customColor = s.background.mode === 'solid' && !BACKGROUND_SWATCHES.some((w) => swatchOn(w.color));

  return (
    <div className="photolab" role="application" aria-label="Photo Lab">
      <header className="pl-top">
        <div className="pl-brand">
          <span className="pl-logo">N</span>
          <b>NATTA STUDIO</b>
          <span className="pl-sep">|</span>
          <span>PHOTO LAB</span>
        </div>
        <nav className="pl-nav" aria-label="เมนู Photo Lab">
          {navItems.map((n) => (
            <button key={n.id} className={`pl-nav-btn${n.on ? ' on' : ''}`} onClick={() => void n.run()}>
              <Icon d={n.icon} />
              <span>{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="pl-top-right">
          <span className={`pl-mode ${mode}`} title={mode === 'local' ? 'ภาพลูกค้าไม่ถูกส่งออกนอกเครื่อง' : mode === 'server' ? 'ภาพถูกส่งไปประมวลผลที่เซิร์ฟเวอร์ของร้าน (ไม่ใช่ผู้ให้บริการ AI ภายนอก)' : 'ใส่ฉากสีเดิม/กรอบ/ข้อความ/ขนาดได้ — ซ่อมภาพและตัดฉากต้องใช้แอปเดสก์ท็อปหรือเข้าสู่ระบบ'}>
            {mode === 'local' ? 'ประมวลผลในเครื่อง' : mode === 'server' ? `เว็บ · เซิร์ฟเวอร์ร้าน${user ? ` (${user.displayName})` : ''}` : 'เว็บ · ยังไม่เข้าสู่ระบบ'}
          </span>
          <button className="pl-icon-btn" title="กลับหน้าหลัก (งานบันทึกไว้ในเครื่องแล้ว)" aria-label="ปิด Photo Lab" onClick={close}>
            <Icon d={I.close} />
          </button>
        </div>
      </header>

      <div className="pl-body">
        {/* ───────── พื้นที่ทำงานซ้าย ───────── */}
        <section className="pl-work" aria-label="พื้นที่ทำงาน">
          <div className="pl-toolbar">
            <button className="pl-btn" onClick={async () => void addFiles(await pickFile(LAB_ACCEPT, true))}>
              <Icon d={I.upload} />
              เพิ่มภาพ
            </button>
            <button className="pl-btn" disabled={!active} onClick={() => void replaceActive()}>
              <Icon d={I.swap} />
              เปลี่ยนภาพ
            </button>
            <button className="pl-btn danger" disabled={!active} onClick={() => active && void removeItem(active.id)}>
              <Icon d={I.trash} />
              ลบภาพ
            </button>
            <span className="pl-grow" />
            <div className="pl-seg" role="tablist" aria-label="มุมมอง">
              {(
                [
                  ['before', 'ต้นฉบับ', !!active],
                  ['after', 'ผลลัพธ์', !!active?.result],
                  ['compare', 'ก่อน / หลัง', !!active?.result || !!active?.aiUrl],
                  ['ai', 'ผล AI', !!active?.aiUrl],
                ] as Array<[View, string, boolean]>
              ).map(([v, l, en]) => (
                <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} disabled={!en} onClick={() => setView(v)}>
                  {l}
                </button>
              ))}
            </div>
            <div className="pl-zoom">
              <button className="pl-icon-btn" aria-label="ซูมออก" disabled={view === 'compare'} onClick={() => setZoom((z) => Math.max(0.25, +(z / 1.25).toFixed(3)))}>
                <Icon d={I.minus} />
              </button>
              <span className="pl-zoom-val">{Math.round(zoom * 100)}%</span>
              <button className="pl-icon-btn" aria-label="ซูมเข้า" disabled={view === 'compare'} onClick={() => setZoom((z) => Math.min(8, +(z * 1.25).toFixed(3)))}>
                <Icon d={I.plus} />
              </button>
              <button className="pl-icon-btn" aria-label="พอดีจอ" title="พอดีจอ" onClick={() => setZoom(1)}>
                <Icon d={I.fit} />
              </button>
            </div>
          </div>

          <div
            className={`pl-stage${dragOver ? ' over' : ''}${!active ? ' empty' : ''}`}
            ref={stageRef}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              void addFiles([...e.dataTransfer.files]);
            }}
            onWheel={(e) => {
              if (!active || view === 'compare' || !(e.ctrlKey || e.metaKey)) return;
              e.preventDefault();
              setZoom((z) => Math.min(8, Math.max(0.25, z * (e.deltaY < 0 ? 1.1 : 1 / 1.1))));
            }}
          >
            {!active ? (
              <button className="pl-drop" onClick={async () => void addFiles(await pickFile(LAB_ACCEPT, true))}>
                <Icon d={I.image} size={48} />
                <b>ลากภาพมาวางที่นี่ · คลิกเพื่อเลือกไฟล์ · หรือกด Ctrl/⌘ + V เพื่อวางภาพ</b>
                <span>JPG · JPEG · PNG · WebP · HEIC — เลือกได้หลายภาพ (สูงสุด {LAB_MAX_FILES} ภาพ) · ภาพเก็บในเครื่องนี้ ต้นฉบับไม่ถูกแก้ไข</span>
              </button>
            ) : view === 'compare' ? (
              <div className="pl-compare">
                <figure>
                  <img src={active.url} alt="ต้นฉบับ" />
                  <figcaption>ต้นฉบับ</figcaption>
                </figure>
                <figure>
                  <img src={active.result?.preview ?? active.aiUrl ?? active.url} alt="ผลลัพธ์" />
                  <figcaption>{active.result ? 'ผลลัพธ์' : 'ผล AI — ตรวจก่อนใช้'}</figcaption>
                </figure>
              </div>
            ) : (
              <div className="pl-canvas">
                {shownUrl && <img src={shownUrl} alt={view === 'after' ? 'ผลลัพธ์' : view === 'ai' ? 'ผลจาก ChatGPT' : 'ต้นฉบับ'} style={imgStyle} onLoad={(e) => setShownNat({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })} draggable={false} className={view === 'after' && transparent ? 'checker' : ''} />}
                {view === 'ai' && <div className="pl-stage-note warn">ภาพจาก AI — ตรวจเทียบต้นฉบับก่อนใช้ทุกครั้ง (AI ในโปรแกรมคงศีรษะเดิม · ภาพจาก ChatGPT อาจเปลี่ยนใบหน้า)</div>}
                {view === 'after' && transparent && <div className="pl-stage-note">ตัวอย่างแสดงบนพื้นขาว — ส่งออก PNG จะเป็นพื้นโปร่งใส</div>}
                {active.status === 'working' && <div className="pl-working">{active.message ?? 'กำลังประมวลผล…'}</div>}
              </div>
            )}
          </div>

          {items.length > 0 && (
            <div className="pl-strip" aria-label="ภาพทั้งหมด">
              {items.map((it) => (
                <button key={it.id} className={`pl-thumb${it.id === activeId ? ' on' : ''}`} onClick={() => setActiveId(it.id)} title={`${it.name} — ${STATUS_LABEL[it.status]}`}>
                  <img src={it.result?.preview ?? it.url} alt="" />
                  <span className={`pl-dot ${it.status}`} />
                </button>
              ))}
              <button className="pl-thumb add" aria-label="เพิ่มภาพ" onClick={async () => void addFiles(await pickFile(LAB_ACCEPT, true))}>
                <Icon d={I.plus} size={22} />
              </button>
            </div>
          )}

          {active && (
            <dl className="pl-info">
              <div>
                <dt>ชื่อไฟล์</dt>
                <dd title={active.name}>{active.name}</dd>
              </div>
              <div>
                <dt>ขนาดพิกเซล</dt>
                <dd>
                  {active.meta.width.toLocaleString()} × {active.meta.height.toLocaleString()} px
                </dd>
              </div>
              <div>
                <dt>อัตราส่วน</dt>
                <dd>{aspectLabel(active.meta.width, active.meta.height)}</dd>
              </div>
              <div>
                <dt>ชนิดไฟล์</dt>
                <dd>
                  {active.meta.mime.replace('image/', '').toUpperCase()} · {formatBytes(active.meta.bytes)}
                  {active.meta.isGrayscale ? ' · ขาวดำ' : ''}
                </dd>
              </div>
              <div>
                <dt>ความละเอียด</dt>
                <dd>{srcMeta?.dpi ? `${srcMeta.dpi} DPI (ในไฟล์)` : 'ไฟล์ไม่ได้ระบุ DPI'}</dd>
              </div>
              <div>
                <dt>ขนาดงานพิมพ์</dt>
                <dd>
                  พิมพ์ได้ถึง {check!.maxWidthCm} × {check!.maxHeightCm} ซม. ที่ {s.dpi} DPI
                </dd>
              </div>
              <div className={`wide lvl-${check!.level}`}>
                <dt>ตรวจกับขนาด {LAB_SIZES.find((z) => z.id === s.size.id)?.label ?? `${s.size.widthMm} × ${s.size.heightMm} มม.`}</dt>
                <dd>{check!.message}</dd>
              </div>
              <div className="wide">
                <dt>สถานะ</dt>
                <dd className={`st-${active.status}`}>
                  {STATUS_LABEL[active.status]}
                  {stale && active.status === 'done' && ' · ตั้งค่าเปลี่ยนแล้ว กดประมวลผลใหม่'}
                  {active.message && active.status !== 'working' ? ` — ${active.message}` : ''}
                </dd>
              </div>
            </dl>
          )}

          <div className="pl-actions">
            <button className="pl-big secondary" onClick={openBrief}>
              <Icon d={I.sparkle} size={22} />
              <span>
                สร้างบรีฟ AI
                <small>ใช้กับ ChatGPT · ไม่ต้องมี API Key</small>
              </span>
            </button>
            <button className="pl-big primary" disabled={!active || active.status === 'working' || batchRunning} onClick={() => void processActive()}>
              <Icon d={I.play} size={22} />
              <span>
                ประมวลผลภาพ
                <small>{mode === 'local' ? 'ในเครื่อง ไม่มีค่าใช้จ่าย' : mode === 'server' ? 'เซิร์ฟเวอร์ของร้าน' : 'ซ่อม/ตัดฉากต้องเข้าสู่ระบบ'}</small>
              </span>
            </button>
          </div>
          {inAppTasks.length > 0 && (
            <div className="pl-inapp">
              <label className="pl-switch">
                <input type="checkbox" checked={aiConsent} onChange={(e) => setAiConsent(e.target.checked)} />
                ยินยอมส่งรูปนี้ให้ AI ของร้าน (มีค่าใช้จ่ายตามงบ AI) — ศีรษะ/ใบหน้าเป็นพิกเซลเดิม ไม่สร้างหน้าใหม่
              </label>
              <button className="pl-btn primary" disabled={!active || !aiConsent || !!aiBusy || batchRunning} onClick={() => void runInAppAi()}>
                <Icon d={I.sparkle} size={16} /> {aiBusy || `ทำด้วย AI ในโปรแกรม: ${inAppTasks.map((t) => t.label).join(' + ')}`}
              </button>
            </div>
          )}
          {aiOnly.length > 0 && (
            <p className="pl-honest">
              <b>ทำในเครื่องไม่ได้:</b> {aiOnly.join(' · ')} — "ประมวลผลภาพ" จะไม่แก้ส่วนนี้
              {inAppTasks.length > 0 ? ' · ชุดและการลงสีใช้ "ทำด้วย AI ในโปรแกรม" ได้ ส่วนอื่นใช้ "สร้างบรีฟ AI"' : ' ใช้ "สร้างบรีฟ AI" แล้วแนบผลกลับมา'}
            </p>
          )}
          {active?.result && (
            <div className="pl-export">
              <span>ส่งออก</span>
              <div className="pl-seg small">
                {(['jpg', 'png', 'pdf'] as const).map((f) => (
                  <button key={f} className={exportFmt === f ? 'on' : ''} onClick={() => setExportFmt(f)}>
                    {f.toUpperCase()}
                  </button>
                ))}
              </div>
              <button className="pl-btn primary" onClick={() => void exportActive()}>
                <Icon d={I.download} />
                บันทึกไฟล์ ({outPx.w} × {outPx.h} px)
              </button>
              <button className="pl-btn" onClick={openInEditor}>
                <Icon d={I.edit} />
                เปิดในหน้าออกแบบ
              </button>
            </div>
          )}
        </section>

        {/* ───────── แผงตั้งค่าขวา ───────── */}
        <aside className="pl-side" aria-label="ตั้งค่าการแต่งภาพ">
          <Acc id="tasks" num="1" title="งานด่วน" open={open.has('tasks')} onToggle={toggleSec} badge={LAB_TASKS.find((t) => t.id === s.task)?.label}>
            <div className="pl-tasks">
              {LAB_TASKS.map((t) => (
                <button
                  key={t.id}
                  className={`pl-task${s.task === t.id ? ' on' : ''}`}
                  aria-pressed={s.task === t.id}
                  onClick={() => {
                    set((p) => applyTask(p, t.id));
                    setOutfitCat(t.outfitCategory ?? null);
                    if (t.id === 'restore') openSec('restore');
                  }}
                >
                  <b>{t.label}</b>
                  <small>{t.hint}</small>
                </button>
              ))}
            </div>
          </Acc>

          <Acc id="bg" num="2" title="ฉากหลัง" open={open.has('bg')} onToggle={toggleSec} badge={BACKGROUND_MODES.find((m) => m.id === s.background.mode)?.label}>
            <div className="pl-chips">
              {BACKGROUND_MODES.map((m) => (
                <button key={m.id} className={`pl-chip${s.background.mode === m.id ? ' on' : ''}`} onClick={() => set((p) => ({ ...p, background: { ...p.background, mode: m.id } }))}>
                  {m.label}
                </button>
              ))}
            </div>
            {s.background.mode === 'solid' && (
              <div className="pl-swatches">
                {BACKGROUND_SWATCHES.map((w) => (
                  <button key={w.id} className={`pl-swatch${swatchOn(w.color) ? ' on' : ''}`} onClick={() => set((p) => ({ ...p, background: { ...p.background, color: w.color } }))}>
                    <span style={{ background: w.color }} />
                    {w.label}
                  </button>
                ))}
                <label className={`pl-swatch${customColor ? ' on' : ''}`}>
                  <input type="color" value={s.background.color} aria-label="เลือกสีเอง" onChange={(e) => set((p) => ({ ...p, background: { ...p.background, color: e.target.value.toUpperCase() } }))} />
                  กำหนดเอง
                </label>
              </div>
            )}
            {(s.background.mode === 'studio' || s.background.mode === 'gradient') && (
              <div className="pl-tiles">
                {(s.background.mode === 'studio' ? STUDIO_BACKGROUNDS : GRADIENT_BACKGROUNDS).map((b) => {
                  const on = s.background.mode === 'studio' ? s.background.studioId === b.id : s.background.gradientId === b.id;
                  return (
                    <button key={b.id} className={`pl-tile${on ? ' on' : ''}`} onClick={() => set((p) => ({ ...p, background: { ...p.background, ...(p.background.mode === 'studio' ? { studioId: b.id } : { gradientId: b.id }) } }))}>
                      <span style={{ background: fillCss(b.fill) }} />
                      {b.label}
                      {on && <i className="pl-tick">✓</i>}
                    </button>
                  );
                })}
              </div>
            )}
            {s.background.mode === 'transparent' && <p className="pl-note">ตัดคนออกจากฉาก (AI ตัดฉากในเครื่อง) — ส่งออกเป็น PNG พื้นโปร่งใส</p>}
            {s.background.mode === 'custom' && (
              <div className="pl-upload-row">
                {s.background.customAssetId && shopThumbs[s.background.customAssetId] && <img src={shopThumbs[s.background.customAssetId]} alt="ฉากหลังที่อัปโหลด" />}
                <button
                  className="pl-btn"
                  onClick={async () => {
                    const id = await uploadShopAsset('ฉากหลัง');
                    if (id) set((p) => ({ ...p, background: { ...p.background, customAssetId: id } }));
                  }}
                >
                  <Icon d={I.upload} />
                  {s.background.customAssetId ? 'เปลี่ยนภาพฉากหลัง' : 'อัปโหลดภาพฉากหลัง'}
                </button>
              </div>
            )}
          </Acc>

          <Acc id="face" num="3" title="ใบหน้าและทรงผม" open={open.has('face')} onToggle={toggleSec} badge={`${s.face.length} รายการ`}>
            <OptionList options={FACE_OPTIONS} value={s.face} onToggle={(id) => set((p) => ({ ...p, face: toggleOption(p.face, id) }))} />
          </Acc>

          <Acc id="outfit" num="4" title="คลังชุด (ภาพชุดจริงของร้าน)" open={open.has('outfit')} onToggle={toggleSec} badge={selectedOutfit ? selectedOutfit.label : s.outfit === 'keep' ? undefined : 'ชุดเดิม'}>
            <input className="pl-input" type="search" placeholder="ค้นหาชุด เช่น สูท ข้าราชการ ไทยจักรี…" value={outfitQ} onChange={(e) => setOutfitQ(e.target.value)} aria-label="ค้นหาชุด" />
            <div className="pl-chips scroll">
              <button className={`pl-chip${outfitCat === null ? ' on' : ''}`} onClick={() => setOutfitCat(null)}>
                ทั้งหมด ({shopOutfits.length})
              </button>
              {OUTFIT_CATEGORIES.filter((c) => c.id !== 'keep').map((c) => {
                const n = shopOutfits.filter((o) => o.category === c.id).length;
                return (
                  <button key={c.id} className={`pl-chip${outfitCat === c.id ? ' on' : ''}`} onClick={() => setOutfitCat(c.id)}>
                    {c.id === 'custom' ? 'ชุดอื่น ๆ ของร้าน' : c.label}
                    {n > 0 && ` (${n})`}
                  </button>
                );
              })}
            </div>
            <div className="pl-outfits">
              <button className={`pl-outfit${s.outfit === 'keep' || (!selectedOutfit && !s.outfit.startsWith('custom:')) ? ' on' : ''}`} onClick={() => set((p) => ({ ...p, outfit: 'keep' }))}>
                <span className="pl-outfit-up">
                  <Icon d={I.user} size={26} />
                </span>
                <span>คงชุดเดิม</span>
                {s.outfit === 'keep' && <i className="pl-tick">✓</i>}
              </button>
              {shownShopOutfits.map((o) => (
                <div key={o.id} className={`pl-outfit real${s.outfit === `custom:${o.id}` ? ' on' : ''}`}>
                  <button className="pl-outfit-pick" aria-pressed={s.outfit === `custom:${o.id}`} title={o.hasAlpha ? 'PNG พื้นโปร่งใส — วางทับในเครื่องได้' : 'ภาพถ่ายชุดจริง — ใช้เป็นภาพอ้างอิงให้ ChatGPT'} onClick={() => void selectShopOutfit(o)}>
                    <img src={o.url} alt="" />
                    <span>{o.label}</span>
                    <small className={`pl-outfit-tag${o.hasAlpha ? ' alpha' : ''}`}>{o.hasAlpha ? 'วางทับได้' : 'ภาพอ้างอิง AI'}</small>
                  </button>
                  {s.outfit === `custom:${o.id}` && <i className="pl-tick">✓</i>}
                  <button className="pl-outfit-del" aria-label={`ลบภาพชุด ${o.label}`} onClick={() => void removeShopOutfit(o)}>
                    ✕
                  </button>
                </div>
              ))}
              {outfitCat !== null &&
                outfitCat !== 'custom' &&
                outfits
                  .filter((t) => !photoTemplates.has(t.id))
                  .map((t) => (
                    <button key={t.id} className="pl-outfit slot" title={`ยังไม่มีภาพจริง — ${t.brief}`} onClick={() => void addShopOutfits({ category: t.category, label: t.label, templateId: t.id })}>
                      <span className="pl-outfit-up">
                        <Icon d={I.upload} size={22} />
                      </span>
                      <span>{t.label}</span>
                      <small className="pl-outfit-tag none">ยังไม่มีภาพจริง</small>
                    </button>
                  ))}
              <button className="pl-outfit slot add" onClick={() => void addShopOutfits(null)}>
                <span className="pl-outfit-up">
                  <Icon d={I.upload} size={26} />
                </span>
                <span>เพิ่มภาพชุดจริง</span>
                <small className="pl-outfit-tag none">{outfitCat && outfitCat !== 'custom' ? `หมวด${OUTFIT_CATEGORIES.find((c) => c.id === outfitCat)?.label ?? ''}` : 'ชุดอื่น ๆ ของร้าน'}</small>
              </button>
              {outfitCat === null && !shopOutfits.length && <p className="pl-note">ยังไม่มีภาพชุดจริง — เลือกหมวด (เช่น ชุดข้าราชการ) แล้วคลิกช่องชุดที่ต้องการเพื่ออัปโหลดภาพชุดของร้าน</p>}
            </div>
            {selectedOutfit && (
              <label className="pl-field">
                <span>ชื่อชุด (ใช้ในบรีฟ)</span>
                <input key={selectedOutfit.id} className="pl-input" defaultValue={selectedOutfit.label} maxLength={80} onBlur={(e) => renameShopOutfit(selectedOutfit, e.target.value)} aria-label="ชื่อชุด" />
              </label>
            )}
            <div className="pl-row">
              <button className="pl-btn small" onClick={() => void exportOutfits()}>
                ส่งออกคลังชุด
              </button>
              <button className="pl-btn small" onClick={() => void importOutfits('file')()}>
                นำเข้าคลังชุด
              </button>
              {user && (
                <button className="pl-btn small" title="คลังชุดเดียวกับหน้า จัดภาพบุคคล" onClick={() => void importOutfits('server')()}>
                  ดึงจากคลังชุดบนเซิร์ฟเวอร์
                </button>
              )}
            </div>
            <p className="pl-note">
              ใช้<b>ภาพชุดจริงของร้านเท่านั้น</b> (ถ่ายชุดบนหุ่น/ไม้แขวน หน้าตรง แสงสว่าง) · ภาพถ่ายปกติ = <b>ภาพอ้างอิงให้ ChatGPT</b> สวมชุดนี้ให้ (แนบภาพคนเป็นภาพที่ 1 ภาพชุดเป็นภาพที่ 2) · <b>PNG พื้นโปร่งใส</b> = วางทับลำตัวในเครื่องได้ แล้วลากปรับในหน้าออกแบบ · คลังเก็บในเครื่องนี้ — ใช้ "ส่งออก/นำเข้า" ย้ายไปเครื่องอื่น
            </p>
          </Acc>

          <Acc id="pose" num="5" title="ท่าทางและมุมภาพ" open={open.has('pose')} onToggle={toggleSec}>
            <OptionList options={POSE_OPTIONS} value={s.pose} onToggle={(id) => set((p) => ({ ...p, pose: toggleOption(p.pose, id) }))} />
          </Acc>

          <Acc id="restore" num="6" title="ซ่อมภาพเก่า" open={open.has('restore')} onToggle={toggleSec} badge={s.restore.length ? `${s.restore.length} รายการ` : undefined}>
            <OptionList options={RESTORE_OPTIONS} value={s.restore} onToggle={(id) => set((p) => ({ ...p, restore: toggleOption(p.restore, id) }))} />
          </Acc>

          <Acc id="frame" num="7" title="กรอบและข้อความ" open={open.has('frame')} onToggle={toggleSec} badge={s.frame.frameId ? FRAME_PRESETS.find((f) => f.id === s.frame.frameId)?.label : s.frame.customFrameAssetId ? 'กรอบของร้าน' : undefined}>
            <div className="pl-label">คลังกรอบ</div>
            <div className="pl-chips">
              <button className={`pl-chip${!s.frame.frameId ? ' on' : ''}`} onClick={() => set((p) => ({ ...p, frame: { ...p.frame, frameId: null } }))}>
                ไม่มีกรอบ
              </button>
              {FRAME_PRESETS.map((f) => (
                <button key={f.id} className={`pl-chip${s.frame.frameId === f.id ? ' on' : ''}${f.category === 'memorial' ? ' memorial' : ''}`} onClick={() => set((p) => ({ ...p, frame: { ...p.frame, frameId: f.id } }))}>
                  {f.label}
                </button>
              ))}
            </div>
            <div className="pl-row">
              <button
                className="pl-btn"
                onClick={async () => {
                  const id = await uploadShopAsset('กรอบ');
                  if (id) set((p) => ({ ...p, frame: { ...p.frame, customFrameAssetId: id } }));
                }}
              >
                <Icon d={I.upload} />
                {s.frame.customFrameAssetId ? 'เปลี่ยนกรอบของร้าน' : 'อัปโหลดกรอบ (PNG โปร่งใส)'}
              </button>
              {s.frame.customFrameAssetId && (
                <button className="pl-btn ghost" onClick={() => set((p) => ({ ...p, frame: { ...p.frame, customFrameAssetId: null } }))}>
                  เอากรอบของร้านออก
                </button>
              )}
            </div>
            <label className="pl-switch">
              <input type="checkbox" checked={s.frame.flowers} onChange={(e) => set((p) => ({ ...p, frame: { ...p.frame, flowers: e.target.checked } }))} />
              ดอกไม้ประดับมุมล่าง (ภาพประกอบ)
            </label>
            <div className="pl-label">ข้อความบนภาพ (ตัวอักษรจริง แก้ได้ ไม่ส่งให้ AI)</div>
            {[0, 1, 2, 3].map((i) => (
              <input
                key={i}
                className="pl-input"
                placeholder={['ชื่อ เช่น คุณแม่สมศรี ใจดี', 'บรรทัด 2 เช่น ชาตะ 1 มกราคม 2490', 'บรรทัด 3 เช่น มรณะ 1 ธันวาคม 2569', 'บรรทัด 4'][i]}
                value={s.frame.lines[i] ?? ''}
                maxLength={120}
                onChange={(e) =>
                  set((p) => {
                    const lines = [...p.frame.lines];
                    while (lines.length <= i) lines.push('');
                    lines[i] = e.target.value;
                    while (lines.length && !lines[lines.length - 1]) lines.pop();
                    return { ...p, frame: { ...p.frame, lines } };
                  })
                }
              />
            ))}
            <div className="pl-grid2">
              <label>
                ฟอนต์
                <select className="pl-input" value={s.frame.fontFamily} onChange={(e) => set((p) => ({ ...p, frame: { ...p.frame, fontFamily: e.target.value } }))}>
                  {BUNDLED_THAI_FONTS.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
              <label>
                ตำแหน่งข้อความ
                <select className="pl-input" value={s.frame.textPos} onChange={(e) => set((p) => ({ ...p, frame: { ...p.frame, textPos: e.target.value as 'top' | 'bottom' } }))}>
                  <option value="bottom">ด้านล่าง</option>
                  <option value="top">ด้านบน</option>
                </select>
              </label>
            </div>
            <label className="pl-range">
              ขนาดตัวอักษร {Math.round(s.frame.fontScale * 100)}%
              <input type="range" min={0.5} max={2} step={0.05} value={s.frame.fontScale} onChange={(e) => set((p) => ({ ...p, frame: { ...p.frame, fontScale: +e.target.value } }))} />
            </label>
          </Acc>

          <Acc id="size" num="8" title="ขนาดงานพิมพ์" open={open.has('size')} onToggle={toggleSec} badge={`${LAB_SIZES.find((z) => z.id === s.size.id)?.label ?? 'กำหนดเอง'} · ${s.dpi} DPI`}>
            <div className="pl-chips">
              {LAB_SIZES.map((z) => (
                <button key={z.id} className={`pl-chip${s.size.id === z.id ? ' on' : ''}`} onClick={() => set((p) => ({ ...p, size: { id: z.id, widthMm: z.widthMm, heightMm: z.heightMm } }))}>
                  {z.label}
                </button>
              ))}
              <button className={`pl-chip${s.size.id === 'custom' ? ' on' : ''}`} onClick={() => set((p) => ({ ...p, size: { ...p.size, id: 'custom' } }))}>
                กำหนดเอง
              </button>
            </div>
            <div className="pl-grid3">
              <label>
                กว้าง (มม.)
                <input className="pl-input" type="number" min={10} max={2000} step={0.1} value={s.size.widthMm} onChange={(e) => +e.target.value > 0 && set((p) => ({ ...p, size: { id: 'custom', widthMm: Math.min(2000, +e.target.value), heightMm: p.size.heightMm } }))} />
              </label>
              <label>
                สูง (มม.)
                <input className="pl-input" type="number" min={10} max={2000} step={0.1} value={s.size.heightMm} onChange={(e) => +e.target.value > 0 && set((p) => ({ ...p, size: { id: 'custom', widthMm: p.size.widthMm, heightMm: Math.min(2000, +e.target.value) } }))} />
              </label>
              <label>
                DPI
                <select className="pl-input" value={DPI_CHOICES.includes(s.dpi) ? s.dpi : 'x'} onChange={(e) => set((p) => ({ ...p, dpi: +e.target.value }))}>
                  {DPI_CHOICES.map((d) => (
                    <option key={d} value={d}>
                      {d}
                      {d === 300 ? ' (มาตรฐาน)' : ''}
                    </option>
                  ))}
                  {!DPI_CHOICES.includes(s.dpi) && <option value="x">{s.dpi}</option>}
                </select>
              </label>
            </div>
            <p className="pl-calc">
              {(s.size.widthMm / 10).toFixed(1)} × {(s.size.heightMm / 10).toFixed(1)} ซม. ที่ {s.dpi} DPI = <b>{outPx.w.toLocaleString()} × {outPx.h.toLocaleString()} px</b> ({aspectLabel(outPx.w, outPx.h)}) · ไฟล์ส่งออกเป็น RGB
            </p>
          </Acc>

          <Acc id="extra" num="9" title="คำสั่งเพิ่มเติม (ภาษาไทย)" open={open.has('extra')} onToggle={toggleSec} badge={s.extra.trim() ? 'มีคำสั่ง' : undefined}>
            <textarea className="pl-input" rows={4} maxLength={1000} placeholder="เช่น ขอให้ปกเสื้อเรียบร้อย, ไม่ต้องยิ้ม, คงแว่นตาไว้" value={s.extra} onChange={(e) => set((p) => ({ ...p, extra: e.target.value }))} />
            <p className="pl-note">รวมเข้าบรีฟ AI อัตโนมัติ ({s.extra.length}/1000) — อย่าใส่ชื่อ เบอร์โทร หรือข้อมูลส่วนตัวของลูกค้า</p>
          </Acc>

          <Acc id="batch" num="10" title="ประมวลผลหลายภาพ" open={open.has('batch')} onToggle={toggleSec} badge={items.length ? `${doneCount}/${items.length}` : undefined}>
            {!items.length ? (
              <p className="pl-note">เพิ่มหลายภาพพร้อมกันที่พื้นที่ด้านซ้าย แล้วประมวลผลด้วยค่าชุดเดียวกัน</p>
            ) : (
              <>
                <ul className="pl-jobs">
                  {items.map((it) => (
                    <li key={it.id} className={it.id === activeId ? 'on' : ''}>
                      <button className="pl-job" onClick={() => setActiveId(it.id)}>
                        <img src={it.url} alt="" />
                        <span className="pl-job-name">{it.name}</span>
                        <span className={`pl-status ${it.status}`}>{it.status === 'done' && it.result?.version !== version ? 'ค่าเปลี่ยน' : STATUS_LABEL[it.status]}</span>
                      </button>
                      {it.status === 'error' && <div className="pl-job-err">{it.message}</div>}
                    </li>
                  ))}
                </ul>
                <div className="pl-row">
                  {batchRunning ? (
                    <button className="pl-btn danger" onClick={() => (stopRef.current = true)}>
                      <Icon d={I.stop} />
                      หยุดหลังภาพนี้
                    </button>
                  ) : (
                    <button className="pl-btn primary" onClick={() => void processAll()}>
                      <Icon d={I.play} />
                      ประมวลผลทั้งหมด ({items.length})
                    </button>
                  )}
                  <button className="pl-btn" disabled={!doneCount || batchRunning} onClick={() => void exportAll()}>
                    <Icon d={I.download} />
                    ส่งออกทั้งหมด ({exportFmt === 'pdf' ? 'JPG' : exportFmt.toUpperCase()})
                  </button>
                </div>
                <p className="pl-note">ทำทีละภาพตามลำดับ (ต้องเปิดหน้าจอนี้ไว้) · {bridge ? 'บันทึกลงโฟลเดอร์ที่เลือก' : 'ดาวน์โหลดเป็น ZIP'} · ต้นฉบับไม่ถูกเขียนทับ</p>
              </>
            )}
          </Acc>
        </aside>
      </div>

      {briefOpen && (
        <Modal title="บรีฟ AI — ChatGPT Assisted Mode" width={760} onClose={() => setBriefOpen(false)}>
          <div className="pl-brief">
            <ol className="pl-steps">
              <li>
                <b>คัดลอกบรีฟ</b> (แก้ข้อความได้ก่อนคัดลอก)
              </li>
              <li>
                <b>เปิด ChatGPT</b> แล้ววางบรีฟ พร้อม<b>แนบภาพต้นฉบับเอง</b>
                {selectedOutfit && (
                  <>
                    {' '}
                    เป็นภาพที่ 1 และ<b>ภาพชุดจริง "{selectedOutfit.label}"</b> เป็นภาพที่ 2{' '}
                    <button className="pl-btn small" onClick={() => downloadBlob(selectedOutfit.blob, `natta-outfit${selectedOutfit.blob.type === 'image/png' ? '.png' : selectedOutfit.blob.type === 'image/webp' ? '.webp' : '.jpg'}`)}>
                      ดาวน์โหลดภาพชุด
                    </button>
                  </>
                )}
              </li>
              <li>
                ดาวน์โหลดภาพที่ได้ แล้วกด <b>แนบภาพผลลัพธ์</b> (หรือ Ctrl/⌘ + V)
              </li>
            </ol>
            <textarea className="pl-input mono" rows={14} value={briefText} onChange={(e) => setBriefText(e.target.value)} aria-label="บรีฟ AI" />
            <div className="pl-row">
              <button
                className="pl-btn primary"
                onClick={async () => {
                  const ok = await copyText(briefText);
                  toast(ok ? 'success' : 'error', ok ? 'คัดลอกบรีฟแล้ว — วางใน ChatGPT พร้อมแนบภาพ' : 'คัดลอกไม่สำเร็จ — เลือกข้อความแล้วกด Ctrl/⌘ + C');
                }}
              >
                <Icon d={I.copy} />
                คัดลอกบรีฟ
              </button>
              <button className="pl-btn" onClick={() => window.open(CHATGPT_URL, '_blank', 'noopener')}>
                <Icon d={I.external} />
                เปิด ChatGPT
              </button>
              <button className="pl-btn" disabled={!active} onClick={() => void attachAi()}>
                <Icon d={I.upload} />
                แนบภาพผลลัพธ์จาก ChatGPT
              </button>
            </div>
            {active?.aiUrl && (
              <div className="pl-ai-result">
                <div className="pl-compare small">
                  <figure>
                    <img src={active.url} alt="ต้นฉบับ" />
                    <figcaption>ต้นฉบับ (เก็บไว้เสมอ)</figcaption>
                  </figure>
                  <figure>
                    <img src={active.aiUrl} alt="ผลจาก ChatGPT" />
                    <figcaption>ผลจาก ChatGPT</figcaption>
                  </figure>
                </div>
                <p className="pl-honest">AI อาจเปลี่ยนใบหน้า ตัวอักษร หรือเครื่องหมายบนชุดโดยไม่ตั้งใจ — ระบบตรวจให้อัตโนมัติไม่ได้ กรุณาตรวจเทียบต้นฉบับด้วยตาก่อนใช้</p>
                <label className="pl-switch">
                  <input type="checkbox" checked={active.useAi} onChange={(e) => patch(active.id, { useAi: e.target.checked, status: 'idle', result: undefined })} />
                  ตรวจแล้ว ใช้ภาพจาก ChatGPT เป็นภาพตั้งต้น (ใส่ฉาก/กรอบ/ข้อความ/ขนาดต่อในเครื่อง)
                </label>
              </div>
            )}
            <p className="pl-note">
              บรีฟไม่มีชื่อหรือข้อความของลูกค้า (ชื่อบนกรอบใส่ในเครื่องเท่านั้น) · โปรแกรมไม่ส่งภาพให้ ChatGPT เอง — ภาพจะไปถึง OpenAI เฉพาะเมื่อคุณแนบเองในเว็บ ChatGPT · ไม่ใช้ API Key และไม่มีค่าใช้จ่ายจากโปรแกรม
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}
