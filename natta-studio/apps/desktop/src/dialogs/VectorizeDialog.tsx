import { useEffect, useState } from 'react';
import { buildUpscaledPrintDocument, type ImageLayer, type VectorizeOutput, type VectorizeParams } from '@natta/shared';
import { Modal, Field, NumberInput } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { useEditor } from '../hooks';
import { assets, type StoredAsset } from '../lib/assets';
import { vectorizeAsset } from '../lib/imagetools';
import { bridge, downloadBlob, pickFile } from '../lib/platform';

const MAX_FILE_MB = 20;
const COLOR_OPTIONS = [0, 2, 3, 4, 6, 8, 12, 16];
const DETAILS: Array<{ id: VectorizeParams['detail']; label: string }> = [
  { id: 'low', label: 'เรียบ' },
  { id: 'medium', label: 'กลาง' },
  { id: 'high', label: 'ละเอียด' },
];
const LS_KEY = 'natta.vectorize';
interface Saved extends VectorizeParams {
  widthCm: number;
}
const DEFAULTS: Saved = { colors: 0, detail: 'medium', removeBackground: false, aiPrep: true, widthCm: 30 };
function loadSaved(): Saved {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(LS_KEY) ?? '{}') as Partial<Saved>) };
  } catch {
    return DEFAULTS;
  }
}

/**
 * แปลงโลโก้/กราฟิกเป็นเวกเตอร์ SVG จริง (ลากเส้นในเครื่อง ไม่มีค่าใช้จ่าย ไม่ส่งภาพออกภายนอก)
 * เปิดจากโมดูล "แปลงเวกเตอร์" (เลือกไฟล์) หรือจากภาพที่เลือกบนงาน (layerId)
 */
export function VectorizeDialog() {
  const close = useApp((s) => s.closeDialog);
  const openTab = useApp((s) => s.openTab);
  const layerId = useApp((s) => s.dialogProps.layerId as string | undefined);
  const { ed } = useEditor();
  const layer = layerId ? (ed?.getDocument().layers.find((l): l is ImageLayer => l.id === layerId && l.type === 'image') ?? null) : null;

  const [cfg, setCfg] = useState<Saved>(loadSaved);
  const set = (p: Partial<Saved>) => setCfg((c) => ({ ...c, ...p }));
  useEffect(() => localStorage.setItem(LS_KEY, JSON.stringify(cfg)), [cfg]);

  const [photo, setPhoto] = useState<StoredAsset | null>(null);
  const [result, setResult] = useState<{ out: VectorizeOutput; url: string; key: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [view, setView] = useState<'after' | 'before'>('after');
  const [zoom, setZoom] = useState(1);
  const [dragOver, setDragOver] = useState(false);

  // ภาพจากเลเยอร์ที่เลือก
  useEffect(() => {
    const id = layer?.src.startsWith('asset:') ? layer.src.slice(6) : null;
    if (!id) return;
    let alive = true;
    void assets
      .load(id)
      .then((a) => alive && setPhoto(a))
      .catch((e) => reportError(e, 'เปิดรูปไม่สำเร็จ'));
    return () => {
      alive = false;
    };
  }, [layer?.src]);
  // เปิดจาก "ทำอะไรกับภาพนี้"
  const initAsset = useApp((s) => s.dialogProps.assetId as string | undefined);
  useEffect(() => {
    if (!initAsset || layer) return;
    let alive = true;
    void assets
      .load(initAsset)
      .then((a) => alive && setPhoto(a))
      .catch((e) => reportError(e, 'เปิดรูปไม่สำเร็จ'));
    return () => {
      alive = false;
    };
  }, [initAsset, layer]);
  useEffect(() => () => void (result && URL.revokeObjectURL(result.url)), [result]);

  const key = photo ? `${photo.id}|${cfg.colors}|${cfg.detail}|${cfg.removeBackground}|${cfg.aiPrep}` : '';
  const current = result && result.key === key ? result : null;
  const isSvg = photo?.mime === 'image/svg+xml';

  const useFile = async (f: File | Blob | undefined, name = 'ภาพ') => {
    if (!f || layer) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return reportError(new Error('รองรับเฉพาะไฟล์ JPG, PNG, WebP'));
    if (f.size > MAX_FILE_MB * 1024 * 1024) return reportError(new Error(`ไฟล์ใหญ่เกิน ${MAX_FILE_MB} MB`));
    try {
      const ext = f.type === 'image/jpeg' ? 'jpg' : f.type.split('/')[1];
      setPhoto(await assets.addLocal(f, f instanceof File && f.name ? f.name : `${name}.${ext}`));
      setResult(null);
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
      if (!f || busy || layer) return;
      e.preventDefault();
      void useFile(f, 'ภาพจากคลิปบอร์ด');
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });
  const dropProps = layer
    ? {}
    : {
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

  const run = async () => {
    if (!photo || isSvg) return;
    setBusy(cfg.aiPrep ? 'กำลังทำความสะอาดภาพด้วย AI และลากเส้น…' : 'กำลังลากเส้น…');
    try {
      const { widthCm: _w, ...params } = cfg;
      const out = await vectorizeAsset(photo.id, params);
      const url = URL.createObjectURL(new Blob([out.svg], { type: 'image/svg+xml' }));
      setResult({ out, url, key });
      setView('after');
    } catch (e) {
      reportError(e, 'แปลงเวกเตอร์ไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  const baseName = (photo?.name ?? 'เวกเตอร์').replace(/\.[^.]+$/, '');
  const svgBlob = () => new Blob([current!.out.svg], { type: 'image/svg+xml' });
  const download = async () => {
    if (!current) return;
    try {
      const name = `${baseName}-เวกเตอร์.svg`;
      if (bridge) await bridge.saveFile(await svgBlob().arrayBuffer(), name, 'SVG', ['svg']);
      else downloadBlob(svgBlob(), name);
    } catch (e) {
      reportError(e, 'บันทึกไฟล์ไม่สำเร็จ');
    }
  };
  const replaceInDoc = async () => {
    if (!current || !layer || !ed) return;
    try {
      const a = await assets.addLocal(svgBlob(), `${baseName}-เวกเตอร์.svg`);
      await ed.replaceImageSource(layer.id, a, true);
      close();
    } catch (e) {
      reportError(e, 'ใส่ภาพเวกเตอร์ไม่สำเร็จ');
    }
  };
  const createDoc = async () => {
    if (!current) return;
    try {
      const a = await assets.addLocal(svgBlob(), `${baseName}-เวกเตอร์.svg`);
      const W = Math.max(1, cfg.widthCm) * 10;
      const H = Math.round(((W * current.out.height) / current.out.width) * 10) / 10;
      const doc = buildUpscaledPrintDocument({ name: `${baseName} (เวกเตอร์)`, src: `asset:${a.id}`, naturalWidth: current.out.width, naturalHeight: current.out.height, paperWidthMm: W, paperHeightMm: H, dpi: 300, fit: 'contain', preserveOriginal: false });
      doc.layers.forEach((l) => (l.role = 'graphic'));
      openTab(doc);
      close();
    } catch (e) {
      reportError(e);
    }
  };

  const shown = view === 'after' && current ? current.url : photo?.url;
  const footer = busy ?? (!photo ? 'เลือกโลโก้หรือกราฟิกที่ต้องการแปลง' : isSvg ? 'ภาพนี้เป็นเวกเตอร์ (SVG) อยู่แล้ว' : current ? `ได้ ${current.out.paths} รูปทรง ${current.out.palette.length} สี · ไฟล์ ${Math.max(1, Math.round(current.out.svg.length / 1024))} KB — ซูมดูขอบก่อนใช้งาน` : 'ตั้งค่าแล้วกด "แปลงเป็นเวกเตอร์"');

  return (
    <Modal
      title="แปลงภาพเป็นเวกเตอร์ (SVG)"
      onClose={close}
      width={940}
      footer={
        <>
          <span className="muted small" style={{ marginRight: 'auto' }}>
            {footer}
          </span>
          <button className="btn" onClick={close}>
            ปิด
          </button>
          <button className="btn" disabled={!current} onClick={() => void download()}>
            ดาวน์โหลด SVG
          </button>
          {layer ? (
            <button className="btn primary" disabled={!current} onClick={() => void replaceInDoc()}>
              แทนภาพเดิมในงาน
            </button>
          ) : (
            <button className="btn primary" disabled={!current} onClick={() => void createDoc()}>
              สร้างงานใหม่
            </button>
          )}
        </>
      }
    >
      <div className="idphoto upscale">
        <div className={`idphoto-crop${dragOver ? ' drag-over' : ''}`} {...dropProps}>
          {photo ? (
            <>
              <div className={`vector-view${cfg.removeBackground && view === 'after' ? ' checker' : ''}`} aria-label="ภาพตัวอย่าง">
                <img src={shown} alt={view === 'after' && current ? 'ผลเวกเตอร์' : 'ภาพต้นฉบับ'} style={{ width: `${zoom * 100}%` }} draggable={false} />
              </div>
              <div className="row">
                <div className="seg">
                  <button className={view === 'before' || !current ? 'on' : ''} onClick={() => setView('before')}>
                    ต้นฉบับ
                  </button>
                  <button className={view === 'after' && current ? 'on' : ''} disabled={!current} onClick={() => setView('after')}>
                    เวกเตอร์
                  </button>
                </div>
                <div className="seg">
                  {[1, 3, 6].map((z) => (
                    <button key={z} className={zoom === z ? 'on' : ''} onClick={() => setZoom(z)}>
                      {z === 1 ? 'ทั้งภาพ' : `ซูม ${z}×`}
                    </button>
                  ))}
                </div>
                {!layer && (
                  <button className="btn" onClick={() => void choose()}>
                    เปลี่ยนรูป
                  </button>
                )}
              </div>
              <p className="muted small">ซูมดู: เวกเตอร์คมทุกขนาด ส่วนต้นฉบับจะแตกเป็นพิกเซล</p>
            </>
          ) : (
            <div className="idphoto-empty">
              <button className="btn primary" onClick={() => void choose()}>
                เลือกรูป
              </button>
              <b>หรือลากภาพมาวาง · วางจากคลิปบอร์ดด้วย Ctrl+V</b>
              <p className="muted small">JPG, PNG, WebP ไม่เกิน {MAX_FILE_MB} MB</p>
              <p className="muted small">เหมาะกับโลโก้ ตราสัญลักษณ์ ตัวอักษรใหญ่ กราฟิกสีเรียบ</p>
            </div>
          )}
        </div>

        <div className="idphoto-side">
          <Field label="จำนวนสี">
            <div className="seg wrap">
              {COLOR_OPTIONS.map((c) => (
                <button key={c} className={cfg.colors === c ? 'on' : ''} onClick={() => set({ colors: c })}>
                  {c === 0 ? 'อัตโนมัติ' : c}
                </button>
              ))}
            </div>
          </Field>
          <Field label="ความละเอียดของเส้น">
            <div className="seg">
              {DETAILS.map((d) => (
                <button key={d.id} className={cfg.detail === d.id ? 'on' : ''} onClick={() => set({ detail: d.id })}>
                  {d.label}
                </button>
              ))}
            </div>
          </Field>
          <label className="check">
            <input type="checkbox" checked={cfg.removeBackground} onChange={(e) => set({ removeBackground: e.target.checked })} /> ลบพื้นหลัง (สีที่ติดขอบภาพ) ให้โปร่งใส
          </label>
          <label className="check">
            <input type="checkbox" checked={cfg.aiPrep} onChange={(e) => set({ aiPrep: e.target.checked })} /> ทำความสะอาดภาพด้วย AI ในเครื่องก่อน (ภาพเล็ก/JPG แตก — ขอบเรียบขึ้น)
          </label>
          <button className="btn primary" disabled={!photo || isSvg || !!busy || !!current} onClick={() => void run()}>
            {busy ? 'กำลังแปลง…' : current ? 'แปลงแล้ว' : 'แปลงเป็นเวกเตอร์'}
          </button>
          {current && (
            <>
              <Field label="สีในไฟล์">
                <div className="swatches">
                  {current.out.palette.map((c) => (
                    <span key={c} title={c} style={{ background: c }} />
                  ))}
                </div>
              </Field>
              {!layer && (
                <Field label="ความกว้างงานใหม่ (ซม.)">
                  <NumberInput value={cfg.widthCm} min={1} max={2000} step={1} onChange={(v) => set({ widthCm: v })} />
                </Field>
              )}
            </>
          )}
          <p className="muted small">
            ลากเส้นในเครื่อง ไม่มีค่าใช้จ่าย ไม่ส่งภาพออกภายนอก · ได้ผลดีกับภาพสีเรียบไม่กี่สี — ภาพถ่าย/ไล่เฉดสีจะออกมาเป็นขั้นสี · ตัวอักษรเล็กที่แตกในภาพเดิมจะได้รูปทรงตามรอยแตก (ไม่ได้อ่านเป็นตัวอักษร) ให้ใช้ "แทนข้อความในภาพด้วยตัวอักษรจริง" กับข้อความ
          </p>
          <p className="muted small">
            ไฟล์ SVG ที่ดาวน์โหลดเป็นเวกเตอร์จริง (สี RGB) — เมื่อวางลงงานแล้วส่งออก PNG/JPG/TIFF/PDF ระบบจะแปลงเป็นภาพตาม DPI ที่เลือก
          </p>
        </div>
      </div>
    </Modal>
  );
}
