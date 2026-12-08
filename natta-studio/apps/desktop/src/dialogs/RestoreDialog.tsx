import { useEffect, useState } from 'react';
import { RESTORE_DEFAULTS, buildUpscaledPrintDocument, restoreOps, type ImageLayer, type RestoreSettings } from '@natta/shared';
import { Modal, Field } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { useEditor } from '../hooks';
import { assets, type StoredAsset } from '../lib/assets';
import { processAsset } from '../lib/imagetools';
import { bridge, downloadBlob, pickFile } from '../lib/platform';

const MAX_FILE_MB = 20;
const LS_KEY = 'natta.restore';
type Saved = RestoreSettings;
function loadSaved(): Saved {
  try {
    return { ...RESTORE_DEFAULTS, ...(JSON.parse(localStorage.getItem(LS_KEY) ?? '{}') as Partial<Saved>) };
  } catch {
    return RESTORE_DEFAULTS;
  }
}

/** Photo Studio → ซ่อมภาพเก่า: ลบฝุ่น/รอยขีด แก้ภาพซีด/อมเหลือง ลดเกรน ปรับชัด — ทำในเครื่อง/เซิร์ฟเวอร์ร้าน ไม่สร้างใบหน้าใหม่ */
export function RestoreDialog() {
  const close = useApp((s) => s.closeDialog);
  const openTab = useApp((s) => s.openTab);
  const layerId = useApp((s) => s.dialogProps.layerId as string | undefined);
  const { ed } = useEditor();
  const layer = layerId ? (ed?.getDocument().layers.find((l): l is ImageLayer => l.id === layerId && l.type === 'image') ?? null) : null;
  const [cfg, setCfg] = useState<Saved>(loadSaved);
  const set = (p: Partial<Saved>) => {
    setCfg((c) => ({ ...c, ...p }));
    setResult(null);
  };
  useEffect(() => localStorage.setItem(LS_KEY, JSON.stringify(cfg)), [cfg]);
  const [photo, setPhoto] = useState<StoredAsset | null>(null);
  const [result, setResult] = useState<StoredAsset | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [split, setSplit] = useState(50);
  const [dragOver, setDragOver] = useState(false);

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

  const useFile = async (f: File | Blob | undefined, name = 'ภาพเก่า') => {
    if (!f) return;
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

  const ops = restoreOps(cfg);
  const run = async () => {
    if (!photo || !ops.length) return;
    setBusy(cfg.ai !== 'off' ? 'กำลังซ่อมภาพ + ปรับชัดด้วย AI… (ภาพใหญ่อาจใช้เวลาหลายนาที)' : 'กำลังซ่อมภาพ…');
    try {
      const a = await processAsset(photo.id, ops, `${photo.name.replace(/\.[^.]+$/, '')}-ซ่อมแล้ว.png`);
      setResult(a);
      setSplit(50);
    } catch (e) {
      reportError(e, 'ซ่อมภาพไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  const replace = async () => {
    if (!ed || !layer || !result) return;
    await ed.replaceImageSource(layer.id, result, false);
    useApp.getState().toast('success', 'แทนภาพเดิมแล้ว (ย้อนกลับได้ด้วย Ctrl+Z)');
    close();
  };
  const create = () => {
    if (!result || !photo) return;
    const W = Math.round((result.width / cfg.dpi) * 25.4 * 10) / 10;
    const H = Math.round((result.height / cfg.dpi) * 25.4 * 10) / 10;
    openTab(
      buildUpscaledPrintDocument({
        name: photo.name.replace(/\.[^.]+$/, '') || 'ภาพซ่อม',
        src: `asset:${result.id}`,
        naturalWidth: result.width,
        naturalHeight: result.height,
        paperWidthMm: W,
        paperHeightMm: H,
        dpi: cfg.dpi,
        fit: 'contain',
        preserveOriginal: true,
      }),
    );
    close();
  };
  const download = async () => {
    if (!result) return;
    try {
      if (bridge) await bridge.saveFile(await result.blob.arrayBuffer(), result.name, 'PNG', ['png']);
      else downloadBlob(result.blob, result.name);
    } catch (e) {
      reportError(e, 'บันทึกไฟล์ไม่สำเร็จ');
    }
  };

  const footer = busy ?? (!photo ? 'เลือกรูปภาพเก่าที่ต้องการซ่อม' : !ops.length ? 'เลือกอย่างน้อยหนึ่งการแก้ไข' : result ? `ซ่อมแล้ว ${result.width}×${result.height} px — ลากแถบเพื่อเทียบก่อน/หลัง` : 'ตั้งค่าแล้วกด "ซ่อมภาพ" แล้วตรวจผลก่อนใช้');
  return (
    <Modal
      title="ซ่อมภาพเก่า"
      onClose={close}
      width={960}
      footer={
        <>
          <span className="muted small" style={{ marginRight: 'auto' }}>
            {footer}
          </span>
          <button className="btn" onClick={close}>
            ยกเลิก
          </button>
          <button className="btn" disabled={!photo || !ops.length || !!busy || !!result} onClick={() => void run()}>
            ซ่อมภาพ
          </button>
          <button className="btn" disabled={!result || !!busy} onClick={() => void download()}>
            ดาวน์โหลด PNG
          </button>
          {layer ? (
            <button className="btn primary" disabled={!result || !!busy} onClick={() => void replace()}>
              แทนภาพเดิมในงาน
            </button>
          ) : (
            <button className="btn primary" disabled={!result || !!busy} onClick={create}>
              สร้างงานใหม่
            </button>
          )}
        </>
      }
    >
      <div className="idphoto">
        <div
          className={`restore-view${dragOver ? ' drag' : ''}`}
          onDragOver={(e) => {
            if (layer || !Array.from(e.dataTransfer.types).includes('Files')) return;
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (!busy && !layer) void useFile(e.dataTransfer.files[0]);
          }}
        >
          {!photo ? (
            <div className="restore-empty">
              <button className="btn primary" onClick={() => void pickFile('image/png,image/jpeg,image/webp').then(([f]) => useFile(f))}>
                เลือกรูปภาพเก่า…
              </button>
              <span className="muted small">หรือลากไฟล์มาวาง / Ctrl+V · JPG PNG WebP ไม่เกิน {MAX_FILE_MB} MB</span>
            </div>
          ) : (
            <div className="restore-compare">
              <div className="restore-frame">
                <img src={photo.url} alt="ก่อนซ่อม" />
                {result && <img className="after" src={result.url} alt="หลังซ่อม" style={{ clipPath: `inset(0 0 0 ${split}%)` }} />}
                {result && <div className="restore-split" style={{ left: `${split}%` }} />}
                {result && (
                  <>
                    <span className="restore-tag left">ก่อน</span>
                    <span className="restore-tag right">หลัง</span>
                  </>
                )}
              </div>
            </div>
          )}
          {result && <input type="range" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} aria-label="เทียบก่อน/หลัง" />}
          {photo && <div className="muted small">{photo.name} · {photo.width}×{photo.height} px</div>}
        </div>
        <div className="idphoto-side">
          <Field label="ลบฝุ่น / คราบจุด">
            <div className="seg">
              {(['ปิด', 'เบา', 'กลาง', 'แรง'] as const).map((l, i) => (
                <button key={l} className={cfg.dust === i ? 'on' : ''} onClick={() => set({ dust: i as Saved['dust'] })}>
                  {l}
                </button>
              ))}
            </div>
          </Field>
          <label className="check">
            <input type="checkbox" checked={cfg.scratches} disabled={!cfg.dust} onChange={(e) => set({ scratches: e.target.checked })} /> รวมรอยขีดบาง ๆ
          </label>
          <Field label="ลดเกรน/นอยส์">
            <div className="seg">
              {(['ปิด', 'เบา', 'กลาง'] as const).map((l, i) => (
                <button key={l} className={cfg.grain === i ? 'on' : ''} onClick={() => set({ grain: i as Saved['grain'] })}>
                  {l}
                </button>
              ))}
            </div>
          </Field>
          <label className="check">
            <input type="checkbox" checked={cfg.levels} onChange={(e) => set({ levels: e.target.checked })} /> ปรับแสง/คอนทราสต์อัตโนมัติ (ภาพซีดจาง)
          </label>
          <Field label={`แก้ภาพอมเหลือง/อมสี (${cfg.color}%)`}>
            <input type="range" min={0} max={100} step={5} value={cfg.color} disabled={cfg.bw} onChange={(e) => set({ color: Number(e.target.value) })} />
          </Field>
          <label className="check">
            <input type="checkbox" checked={cfg.bw} onChange={(e) => set({ bw: e.target.checked })} /> ทำเป็นภาพขาวดำ
          </label>
          <Field label="ปรับชัดด้วย AI ในเครื่อง (ท้ายสุด)">
            <select value={cfg.ai} onChange={(e) => set({ ai: e.target.value as Saved['ai'] })}>
              <option value="off">ไม่ใช้</option>
              <option value="sharpen">ปรับชัด (ขนาดเดิม)</option>
              <option value="x2">ปรับชัด + ขยาย ×2</option>
              <option value="x4">ปรับชัด + ขยาย ×4</option>
            </select>
          </Field>
          {cfg.ai !== 'off' && (
            <Field label={`ความแรง AI (${Math.min(60, cfg.aiStrength)}%)`} hint="จำกัดไม่เกิน 60% เพื่อไม่ให้ AI เปลี่ยนหน้าตาบุคคล">
              <input type="range" min={10} max={60} step={5} value={Math.min(60, cfg.aiStrength)} onChange={(e) => set({ aiStrength: Number(e.target.value) })} />
            </Field>
          )}
          {!layer && (
            <Field label="ความละเอียดงานใหม่">
              <select value={cfg.dpi} onChange={(e) => setCfg((c) => ({ ...c, dpi: Number(e.target.value) }))}>
                {[150, 200, 300].map((d) => (
                  <option key={d} value={d}>
                    {d} DPI
                  </option>
                ))}
              </select>
            </Field>
          )}
          <p className="muted small">
            ฝุ่น/รอยขีดถูกแทนด้วยค่าเฉลี่ยจากพิกเซลรอบข้างเฉพาะจุด — ไม่สร้างใบหน้าใหม่ และข้ามจุดในบริเวณที่มีรายละเอียดมาก (ตา ปาก) ทำในเครื่อง/เซิร์ฟเวอร์ของร้าน ไม่ส่งรูปออกภายนอก ไม่มีค่าใช้จ่าย
            <br />
            ยังซ่อมรอยฉีกขาด/ส่วนที่หายไปขนาดใหญ่ไม่ได้ (ลงสีภาพขาวดำ: ใช้ PHOTO LAB หรือแถบ "AI แต่งภาพบุคคล" · ต้องมี Image Provider) · รอยขีดหนาหรือคราบใหญ่อาจเหลืออยู่ — เทียบก่อน/หลังทุกครั้ง
          </p>
        </div>
      </div>
    </Modal>
  );
}
