import { useEffect, useMemo, useRef, useState } from 'react';
import { IMPOSITION_SHEETS, buildImpositionSheet, computeImposition, cutPathsFromDocument, hasCutLayers, sheetsNeeded, stripCutLayers, type CutPath, type ImpositionLayout, type ImpositionMarks, type ImpositionRotate } from '@natta/shared';
import { Modal, Field, NumberInput } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { useActiveTab } from '../hooks';
import { assets, type StoredAsset } from '../lib/assets';
import { pickFile } from '../lib/platform';
import { renderDocumentPng, renderPreview, rotateImage90 } from '../editor/export';

const VIEW = 440;
const MAX_FILE_MB = 20;
const LS_KEY = 'natta.imposition';
type Source = 'doc' | 'image';
interface Saved {
  source: Source;
  sheetId: string;
  sheetW: number;
  sheetH: number;
  margin: number;
  gap: number;
  rotate: ImpositionRotate;
  marks: ImpositionMarks;
  maxCount: number;
  quantity: number;
  dpi: number;
  imgWidthMm: number;
  imgBleed: number;
}
const DEFAULTS: Saved = { source: 'doc', sheetId: 'a4', sheetW: 210, sheetH: 297, margin: 5, gap: 4, rotate: 'auto', marks: 'ticks', maxCount: 0, quantity: 0, dpi: 300, imgWidthMm: 90, imgBleed: 0 };
function loadSaved(): Saved {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(LS_KEY) ?? '{}') as Partial<Saved>) };
  } catch {
    return DEFAULTS;
  }
}

/** Print Studio → จัดหน้าพิมพ์: วางงานชิ้นเดียวหลายชิ้นต่อแผ่น พร้อมระยะตัดตกและเส้นตัด → สร้างเป็นงานใหม่ (ส่งออก PDF/CMYK ได้ตามปกติ) */
export function ImpositionDialog() {
  const close = useApp((s) => s.closeDialog);
  const openTab = useApp((s) => s.openTab);
  const tab = useActiveTab();
  const doc = tab?.controller.getDocument() ?? null;
  const [cfg, setCfg] = useState<Saved>(() => ({ ...loadSaved(), ...(tab ? {} : { source: 'image' as Source }) }));
  const set = (p: Partial<Saved>) => setCfg((c) => ({ ...c, ...p }));
  useEffect(() => localStorage.setItem(LS_KEY, JSON.stringify(cfg)), [cfg]);

  const [photo, setPhoto] = useState<StoredAsset | null>(null);
  const [thumb, setThumb] = useState<HTMLImageElement | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const fromDoc = cfg.source === 'doc' && !!doc;

  // ขนาดชิ้นงาน
  const item = fromDoc
    ? { w: doc!.size.widthMm, h: doc!.size.heightMm, bleed: doc!.bleedMm, label: `${doc!.name} · ${doc!.size.widthMm}×${doc!.size.heightMm} มม. · ตัดตก ${doc!.bleedMm} มม.` }
    : photo
      ? { w: cfg.imgWidthMm, h: Math.round(((cfg.imgWidthMm * photo.height) / photo.width) * 10) / 10, bleed: cfg.imgBleed, label: `${photo.name} · ${photo.width}×${photo.height} px` }
      : null;
  const sheet = cfg.sheetId === 'custom' ? { widthMm: cfg.sheetW, heightMm: cfg.sheetH } : (IMPOSITION_SHEETS.find((s) => s.id === cfg.sheetId) ?? IMPOSITION_SHEETS[0]!);

  const layout = useMemo<ImpositionLayout | null>(() => {
    if (!item) return null;
    try {
      return computeImposition({
        itemWidthMm: item.w,
        itemHeightMm: item.h,
        bleedMm: Math.max(0, item.bleed),
        sheetWidthMm: sheet.widthMm,
        sheetHeightMm: sheet.heightMm,
        marginMm: Math.max(0, cfg.margin),
        gapMm: Math.max(0, cfg.gap),
        rotate: cfg.rotate,
        maxCount: cfg.maxCount > 0 ? cfg.maxCount : undefined,
      });
    } catch {
      return null;
    }
  }, [item?.w, item?.h, item?.bleed, sheet.widthMm, sheet.heightMm, cfg.margin, cfg.gap, cfg.rotate, cfg.maxCount]);

  // ภาพย่อของชิ้นงานสำหรับแสดงตัวอย่าง
  useEffect(() => {
    let alive = true;
    let url: string | null = null;
    const load = (u: string) => {
      const im = new Image();
      im.onload = () => alive && setThumb(im);
      im.src = u;
    };
    setThumb(null);
    if (fromDoc) {
      void renderPreview(doc!, 400)
        .then((u) => {
          url = u;
          load(u);
        })
        .catch(() => {});
    } else if (photo) load(photo.url);
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [fromDoc, photo?.id, tab?.id]);

  // ----- วาดตัวอย่างแผ่น -----
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = VIEW * dpr;
    cv.height = VIEW * dpr;
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#E8ECF0';
    g.fillRect(0, 0, VIEW, VIEW);
    const SW = layout?.sheetWidthMm ?? sheet.widthMm;
    const SH = layout?.sheetHeightMm ?? sheet.heightMm;
    const k = (VIEW - 24) / Math.max(SW, SH);
    const ox = (VIEW - SW * k) / 2;
    const oy = (VIEW - SH * k) / 2;
    g.fillStyle = '#FFFFFF';
    g.shadowColor = 'rgba(16,42,67,0.25)';
    g.shadowBlur = 8;
    g.fillRect(ox, oy, SW * k, SH * k);
    g.shadowBlur = 0;
    // ขอบที่เครื่องพิมพ์ไม่พิมพ์
    g.setLineDash([4, 3]);
    g.strokeStyle = '#C3CCD6';
    g.strokeRect(ox + cfg.margin * k, oy + cfg.margin * k, (SW - 2 * cfg.margin) * k, (SH - 2 * cfg.margin) * k);
    g.setLineDash([]);
    if (!layout || !item) return;
    const b = Math.max(0, item.bleed);
    for (const c of layout.cells) {
      const x = ox + c.x * k;
      const y = oy + c.y * k;
      const w = layout.itemWidthMm * k;
      const h = layout.itemHeightMm * k;
      if (b > 0) {
        g.fillStyle = 'rgba(231,76,60,0.18)';
        const ib = Math.min(b, layout.innerBleedMm);
        g.fillRect(x - ib * k, y - ib * k, w + 2 * ib * k, h + 2 * ib * k);
      }
      if (thumb) {
        g.save();
        g.beginPath();
        g.rect(x, y, w, h);
        g.clip();
        if (layout.rotated) {
          g.translate(x + w, y);
          g.rotate(Math.PI / 2);
          g.drawImage(thumb, 0, 0, h, w);
        } else g.drawImage(thumb, x, y, w, h);
        g.restore();
      } else {
        g.fillStyle = '#DCE6F0';
        g.fillRect(x, y, w, h);
      }
      g.strokeStyle = cfg.marks === 'outline' ? '#000' : '#3F82C4';
      g.lineWidth = 0.75;
      g.strokeRect(x, y, w, h);
    }
  });

  const useFile = async (f: File | Blob | undefined, name = 'ภาพ') => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return reportError(new Error('รองรับเฉพาะไฟล์ JPG, PNG, WebP'));
    if (f.size > MAX_FILE_MB * 1024 * 1024) return reportError(new Error(`ไฟล์ใหญ่เกิน ${MAX_FILE_MB} MB`));
    try {
      const ext = f.type === 'image/jpeg' ? 'jpg' : f.type.split('/')[1];
      const a = await assets.addLocal(f, f instanceof File && f.name ? f.name : `${name}.${ext}`);
      setPhoto(a);
      // ขนาดเริ่มต้นตาม 300 DPI (แก้ได้)
      set({ source: 'image', imgWidthMm: Math.max(5, Math.round((a.width / 300) * 25.4)) });
    } catch (e) {
      reportError(e, 'เปิดรูปไม่สำเร็จ');
    }
  };
  const choose = async () => {
    const [f] = await pickFile('image/png,image/jpeg,image/webp');
    await useFile(f);
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files ?? []).find((x) => x.type.startsWith('image/'));
      if (!f || busy) return;
      e.preventDefault();
      void useFile(f, 'ภาพจากคลิปบอร์ด');
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });
  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      if (!Array.from(e.dataTransfer.types).includes('Files')) return;
      e.preventDefault();
      setDragOver(true);
    },
    onDragLeave: () => setDragOver(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      if (!busy) void useFile(e.dataTransfer.files[0]);
    },
  };

  const create = async () => {
    if (!layout || !item || !layout.count) return;
    setBusy('กำลังเตรียมชิ้นงาน…');
    try {
      let blob: Blob;
      let name: string;
      let cutPaths: CutPath[] = [];
      if (fromDoc) {
        // เส้นไดคัทของงาน → ไม่เรนเดอร์ลงภาพ แต่วางเป็นเส้นเวกเตอร์ให้ทุกชิ้นบนแผ่น
        cutPaths = hasCutLayers(doc!) ? cutPathsFromDocument(doc!) : [];
        const printable = cutPaths.length ? stripCutLayers(doc!) : doc!;
        const r = await renderDocumentPng(printable, cfg.dpi, true, (d, t) => setBusy(`กำลังเรนเดอร์ชิ้นงาน ${d}/${t}…`));
        blob = r.blob;
        name = doc!.name;
      } else {
        blob = photo!.blob;
        name = photo!.name.replace(/\.[^.]+$/, '');
      }
      if (layout.rotated) blob = await rotateImage90(blob);
      const a = await assets.addLocal(blob.type === 'image/png' || blob.type === 'image/jpeg' || blob.type === 'image/webp' ? blob : new Blob([blob], { type: 'image/png' }), `${name}-ชิ้นงาน.png`);
      const sheetName = `${name} จัดหน้า ${layout.count} ชิ้น`;
      const sheetDoc = buildImpositionSheet({ name: sheetName, layout, bleedMm: Math.max(0, item.bleed), src: `asset:${a.id}`, naturalWidth: a.width, naturalHeight: a.height, marks: cfg.marks, dpi: cfg.dpi, cutPaths });
      openTab(sheetDoc);
      close();
      if (cutPaths.length) useApp.getState().toast('success', `วางเส้นไดคัทให้ทั้ง ${layout.count} ชิ้นแล้ว — ส่งออก PDF แล้วเส้นจะเป็นสี spot CutContour`);
    } catch (e) {
      reportError(e, 'จัดหน้าพิมพ์ไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  const tooSmallGap = !!item && item.bleed > 0 && cfg.gap > 0 && cfg.gap < 2 * item.bleed;
  const footer =
    busy ??
    (!item
      ? 'เลือกงานที่เปิดอยู่ หรือเลือกไฟล์ภาพ'
      : !layout
        ? 'ขนาดไม่ถูกต้อง'
        : !layout.count
          ? 'กระดาษเล็กเกินไปสำหรับงานขนาดนี้ (ลองลดขอบกระดาษ/ระยะห่าง หรือเลือกกระดาษใหญ่ขึ้น)'
          : `ได้ ${layout.count} ชิ้น/แผ่น (${layout.cols}×${layout.rows}) · ใช้พื้นที่ ${layout.usedPercent}%${layout.rotated ? ' · หมุนชิ้นงาน 90°' : ''}${cfg.quantity > 0 ? ` · ${cfg.quantity.toLocaleString()} ชิ้น = ${sheetsNeeded(cfg.quantity, layout.count).toLocaleString()} แผ่น` : ''}`);

  return (
    <Modal
      title="จัดหน้าพิมพ์ (หลายชิ้นต่อแผ่น)"
      onClose={close}
      width={940}
      footer={
        <>
          <span className="muted small imposition-info" style={{ marginRight: 'auto' }}>
            {footer}
          </span>
          <button className="btn" onClick={close}>
            ปิด
          </button>
          <button className="btn primary" disabled={!layout?.count || !!busy} onClick={() => void create()}>
            สร้างแผ่นพิมพ์
          </button>
        </>
      }
    >
      <div className="idphoto">
        <div className={`idphoto-crop${dragOver ? ' drag-over' : ''}`} {...dropProps}>
          <canvas ref={canvas} style={{ width: VIEW, height: VIEW }} aria-label="ตัวอย่างแผ่นพิมพ์" />
          <p className="muted small">กรอบฟ้า = ขนาดตัด · สีแดงอ่อน = ระยะตัดตก · เส้นประ = ขอบที่เครื่องพิมพ์ไม่พิมพ์</p>
        </div>

        <div className="idphoto-side">
          <Field label="ชิ้นงาน">
            <div className="seg">
              <button className={fromDoc ? 'on' : ''} disabled={!doc} onClick={() => set({ source: 'doc' })} title={doc ? '' : 'ยังไม่มีงานที่เปิดอยู่'}>
                งานที่เปิดอยู่
              </button>
              <button className={!fromDoc ? 'on' : ''} onClick={() => set({ source: 'image' })}>
                ไฟล์ภาพ
              </button>
            </div>
          </Field>
          {!fromDoc && (
            <div className="row">
              <button className="btn" onClick={() => void choose()}>
                {photo ? 'เปลี่ยนรูป' : 'เลือกรูป'}
              </button>
              <span className="muted small">หรือลากภาพมาวาง / Ctrl+V</span>
            </div>
          )}
          {item && <p className="small">{item.label}</p>}
          {!fromDoc && photo && (
            <div className="row">
              <Field label="กว้างชิ้นงาน (มม.)">
                <NumberInput value={cfg.imgWidthMm} min={5} max={2000} step={1} onChange={(v) => set({ imgWidthMm: v })} />
              </Field>
              <Field label="สูง (มม.)">
                <NumberInput value={item!.h} disabled onChange={() => {}} />
              </Field>
              <Field label="ภาพมีตัดตกแล้ว (มม.)">
                <NumberInput value={cfg.imgBleed} min={0} max={20} step={0.5} onChange={(v) => set({ imgBleed: v })} />
              </Field>
            </div>
          )}
          <Field label="กระดาษ">
            <select value={cfg.sheetId} onChange={(e) => set({ sheetId: e.target.value })}>
              {IMPOSITION_SHEETS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
              <option value="custom">กำหนดเอง</option>
            </select>
          </Field>
          {cfg.sheetId === 'custom' && (
            <div className="row">
              <Field label="กว้าง (มม.)">
                <NumberInput value={cfg.sheetW} min={20} max={5000} step={1} onChange={(v) => set({ sheetW: v })} />
              </Field>
              <Field label="สูง (มม.)">
                <NumberInput value={cfg.sheetH} min={20} max={5000} step={1} onChange={(v) => set({ sheetH: v })} />
              </Field>
            </div>
          )}
          <div className="row">
            <Field label="ขอบกระดาษ (มม.)">
              <NumberInput value={cfg.margin} min={0} max={50} step={0.5} onChange={(v) => set({ margin: v })} />
            </Field>
            <Field label="ระยะห่างชิ้น (มม.)">
              <NumberInput value={cfg.gap} min={0} max={50} step={0.5} onChange={(v) => set({ gap: v })} />
            </Field>
            <Field label="ชิ้นต่อแผ่นสูงสุด">
              <NumberInput value={cfg.maxCount} min={0} max={500} step={1} digits={0} onChange={(v) => set({ maxCount: Math.round(v) })} />
            </Field>
          </div>
          {tooSmallGap && <p className="muted small">ระยะห่างน้อยกว่า 2 เท่าของตัดตก — ตัดตกด้านในเหลือ {cfg.gap / 2} มม. (ระยะห่าง 0 = ตัดชนกัน)</p>}
          <Field label="หมุนชิ้นงาน">
            <div className="seg">
              {(
                [
                  ['auto', 'อัตโนมัติ (ได้มากสุด)'],
                  ['none', 'ไม่หมุน'],
                  ['rotate', 'หมุน 90°'],
                ] as const
              ).map(([id, label]) => (
                <button key={id} className={cfg.rotate === id ? 'on' : ''} onClick={() => set({ rotate: id })}>
                  {label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="เส้นตัด">
            <div className="seg">
              {(
                [
                  ['ticks', 'ขีดที่ขอบแผ่น'],
                  ['outline', 'กรอบรอบชิ้น'],
                  ['none', 'ไม่มี'],
                ] as const
              ).map(([id, label]) => (
                <button key={id} className={cfg.marks === id ? 'on' : ''} onClick={() => set({ marks: id })}>
                  {label}
                </button>
              ))}
            </div>
          </Field>
          <div className="row">
            <Field label="จำนวนที่ต้องการ (ชิ้น)">
              <NumberInput value={cfg.quantity} min={0} max={1_000_000} step={10} digits={0} onChange={(v) => set({ quantity: Math.round(v) })} />
            </Field>
            {fromDoc && (
              <Field label="ความละเอียดชิ้นงาน">
                <select value={cfg.dpi} onChange={(e) => set({ dpi: Number(e.target.value) })}>
                  <option value={150}>150 DPI</option>
                  <option value={300}>300 DPI</option>
                </select>
              </Field>
            )}
          </div>
          <p className="muted small">
            ระบบสร้างแผ่นพิมพ์เป็นงานใหม่ — ตรวจแล้วกด "ส่งออก" เลือก PDF/TIFF/CMYK ได้ตามปกติ · ชิ้นงานจากงานที่เปิดอยู่จะถูกเรนเดอร์เป็นภาพตาม DPI ที่เลือก (ไฟล์ส่งออกเป็นภาพ ไม่ใช่เวกเตอร์ เหมือนการส่งออกปกติ)
          </p>
        </div>
      </div>
    </Modal>
  );
}
