import { useEffect, useRef, useState } from 'react';
import { BATCH_DEFAULTS, BATCH_MAX_FILES, batchFileName, batchOps, batchWarnings, fitMaxSide, type BatchSettings } from '@natta/shared';
import { Modal, Field, NumberInput } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { processImageBlob } from '../lib/imagetools';
import { bridge, downloadBlob, pickFile, setJpegDpi, setPngDpi } from '../lib/platform';
import { buildZip } from '../lib/zip';

const MAX_FILE_MB = 20;
const LS_KEY = 'natta.batch';

interface Item {
  key: number;
  file: File;
  status: 'wait' | 'run' | 'done' | 'error';
  message?: string;
  out?: { name: string; blob: Blob; width: number; height: number };
}

function loadSaved(): BatchSettings {
  try {
    return { ...BATCH_DEFAULTS, ...(JSON.parse(localStorage.getItem(LS_KEY) ?? '{}') as Partial<BatchSettings>) };
  } catch {
    return BATCH_DEFAULTS;
  }
}

/** เข้ารหัสผลลัพธ์: ย่อตามขนาดสูงสุด, PNG/JPG, ฝัง DPI */
async function encode(blob: Blob, s: BatchSettings): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(blob);
  try {
    const { width, height } = fitMaxSide(bmp.width, bmp.height, s.maxSide);
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const g = c.getContext('2d')!;
    if (s.format === 'jpg') {
      g.fillStyle = '#FFFFFF';
      g.fillRect(0, 0, width, height);
    }
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, width, height);
    const type = s.format === 'jpg' ? 'image/jpeg' : 'image/png';
    const raw = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('เข้ารหัสภาพไม่สำเร็จ (หน่วยความจำไม่พอ)'))), type, s.jpegQuality / 100));
    return { blob: s.format === 'jpg' ? await setJpegDpi(raw, s.dpi) : await setPngDpi(raw, s.dpi), width, height };
  } finally {
    bmp.close();
  }
}

/** Print Studio → ประมวลผลหลายภาพ: ตั้งค่าครั้งเดียว ใช้กับทุกภาพ แล้วบันทึกลงโฟลเดอร์ (แอปเดสก์ท็อป) หรือดาวน์โหลด ZIP (เว็บ) */
export function BatchDialog() {
  const close = useApp((s) => s.closeDialog);
  const preset = useApp((st) => st.dialogProps.preset as Partial<BatchSettings> | undefined);
  const [s, setS] = useState<BatchSettings>(() => ({ ...loadSaved(), ...(preset ?? {}) }));
  const set = (p: Partial<BatchSettings>) => setS((c) => ({ ...c, ...p }));
  useEffect(() => localStorage.setItem(LS_KEY, JSON.stringify(s)), [s]);
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [folder, setFolder] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const stop = useRef(false);
  const seq = useRef(1);
  const ops = batchOps(s);
  const warnings = batchWarnings(s);
  const done = items.filter((i) => i.status === 'done');
  const failed = items.filter((i) => i.status === 'error');

  const addFiles = (files: File[]) => {
    if (running) return;
    const ok: Item[] = [];
    const bad: string[] = [];
    for (const f of files) {
      if (!/^image\/(png|jpeg|webp)$/.test(f.type)) bad.push(`${f.name}: ไม่ใช่ JPG/PNG/WebP`);
      else if (f.size > MAX_FILE_MB * 1024 * 1024) bad.push(`${f.name}: ใหญ่เกิน ${MAX_FILE_MB} MB`);
      else ok.push({ key: seq.current++, file: f, status: 'wait' });
    }
    setItems((cur) => {
      const room = BATCH_MAX_FILES - cur.length;
      if (ok.length > room) bad.push(`เพิ่มได้สูงสุด ${BATCH_MAX_FILES} ภาพต่อครั้ง`);
      return [...cur, ...ok.slice(0, Math.max(0, room))];
    });
    if (bad.length) reportError(new Error(bad.slice(0, 4).join(' · ') + (bad.length > 4 ? ` และอีก ${bad.length - 4} รายการ` : '')));
  };
  const choose = async () => addFiles(await pickFile('image/png,image/jpeg,image/webp', true));
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const fs = Array.from(e.clipboardData?.files ?? []).filter((x) => x.type.startsWith('image/'));
      if (!fs.length || running) return;
      e.preventDefault();
      addFiles(fs);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const patch = (key: number, p: Partial<Item>) => setItems((cur) => cur.map((i) => (i.key === key ? { ...i, ...p } : i)));

  const start = async () => {
    const todo = items.filter((i) => i.status !== 'done');
    if (!todo.length) return;
    let dir = folder;
    if (bridge) {
      dir = await bridge.chooseFolder();
      if (!dir) return;
      setFolder(dir);
    }
    stop.current = false;
    setRunning(true);
    const used = new Set(items.filter((i) => i.out).map((i) => i.out!.name.toLowerCase()));
    for (const it of todo) {
      if (stop.current) break;
      patch(it.key, { status: 'run', message: undefined });
      try {
        const processed = ops.length ? await processImageBlob(it.file, it.file.name, ops) : it.file;
        const enc = await encode(processed, s);
        const name = batchFileName(it.file.name, s, used);
        if (bridge && dir) await bridge.writeFileInFolder(dir, name, await enc.blob.arrayBuffer());
        patch(it.key, { status: 'done', out: { name, ...enc } });
      } catch (e) {
        patch(it.key, { status: 'error', message: (e as Error).message });
      }
    }
    setRunning(false);
  };

  const downloadZip = async () => {
    const files = await Promise.all(done.map(async (i) => ({ name: i.out!.name, data: new Uint8Array(await i.out!.blob.arrayBuffer()) })));
    downloadBlob(new Blob([buildZip(files)], { type: 'application/zip' }), `natta-ภาพ-${files.length}-ไฟล์.zip`);
  };

  const footer = running
    ? `กำลังประมวลผล ${done.length + failed.length + 1}/${items.length}…`
    : !items.length
      ? 'เพิ่มภาพที่ต้องการประมวลผล'
      : `${items.length} ภาพ · เสร็จ ${done.length}${failed.length ? ` · ผิดพลาด ${failed.length}` : ''}${bridge && folder && done.length ? ` · บันทึกที่ ${folder}` : ''}`;

  const seg = <T extends string | number>(value: T, options: Array<[T, string]>, onPick: (v: T) => void) => (
    <div className="seg wrap">
      {options.map(([v, label]) => (
        <button key={String(v)} className={value === v ? 'on' : ''} disabled={running} onClick={() => onPick(v)}>
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <Modal
      title="ประมวลผลหลายภาพ"
      onClose={() => !running && close()}
      width={980}
      footer={
        <>
          <span className="muted small batch-info" style={{ marginRight: 'auto' }}>
            {footer}
          </span>
          <button className="btn" disabled={running} onClick={close}>
            ปิด
          </button>
          {running ? (
            <button className="btn" onClick={() => (stop.current = true)}>
              หยุดหลังภาพนี้
            </button>
          ) : (
            <>
              {!bridge && (
                <button className="btn" disabled={!done.length} onClick={() => void downloadZip()}>
                  ดาวน์โหลด ZIP ({done.length})
                </button>
              )}
              <button className="btn primary" disabled={!items.some((i) => i.status !== 'done')} onClick={() => void start()}>
                {bridge ? 'เลือกโฟลเดอร์และเริ่ม' : 'เริ่มประมวลผล'}
              </button>
            </>
          )}
        </>
      }
    >
      <div className="batch">
        <div
          className={`batch-list${dragOver ? ' drag-over' : ''}`}
          onDragOver={(e) => {
            if (!Array.from(e.dataTransfer.types).includes('Files')) return;
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            addFiles(Array.from(e.dataTransfer.files));
          }}
        >
          <div className="row">
            <button className="btn primary" disabled={running} onClick={() => void choose()}>
              เพิ่มภาพ
            </button>
            <button className="btn" disabled={running || !items.length} onClick={() => setItems([])}>
              ล้างรายการ
            </button>
            <span className="muted small">ลากหลายไฟล์มาวาง / Ctrl+V · สูงสุด {BATCH_MAX_FILES} ภาพ ภาพละไม่เกิน {MAX_FILE_MB} MB</span>
          </div>
          {items.length ? (
            <ul>
              {items.map((i) => (
                <li key={i.key} className={`batch-item ${i.status}`}>
                  <span className="batch-name" title={i.file.name}>
                    {i.file.name}
                  </span>
                  <span className="muted small">{(i.file.size / 1024 / 1024).toFixed(1)} MB</span>
                  <span className="batch-status small">
                    {i.status === 'wait' && 'รอ'}
                    {i.status === 'run' && 'กำลังทำ…'}
                    {i.status === 'done' && `เสร็จ ${i.out!.width}×${i.out!.height}`}
                    {i.status === 'error' && `ผิดพลาด: ${i.message}`}
                  </span>
                  {!running && i.status === 'done' && !bridge && (
                    <button className="icon-btn" title="ดาวน์โหลดไฟล์นี้" onClick={() => downloadBlob(i.out!.blob, i.out!.name)}>
                      ⤓
                    </button>
                  )}
                  {!running && (
                    <button className="icon-btn" title="เอาออก" onClick={() => setItems((cur) => cur.filter((x) => x.key !== i.key))}>
                      ✕
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <div className="idphoto-empty batch-empty">
              <b>ลากภาพหลายไฟล์มาวางที่นี่</b>
              <p className="muted small">เช่น รูปลูกค้าทั้งชุดที่ต้องปรับแสง ขยาย ตัดฉาก หรือย่อ/แปลงเป็น JPG ก่อนส่งพิมพ์</p>
            </div>
          )}
        </div>

        <div className="idphoto-side">
          <label className="check">
            <input type="checkbox" checked={s.autoLevels} disabled={running} onChange={(e) => set({ autoLevels: e.target.checked })} /> ปรับระดับแสง/สีอัตโนมัติ
          </label>
          <Field label="ลดนอยส์">
            {seg<0 | 1 | 2 | 3>(s.denoise, [
              [0, 'ไม่ลด'],
              [1, 'น้อย'],
              [2, 'กลาง'],
              [3, 'มาก'],
            ], (v) => set({ denoise: v }))}
          </Field>
          <label className="check" title="ผสมเฉพาะบริเวณโทนผิวให้เนียนขึ้น ทำในเครื่อง ไม่ส่งรูปออก และไม่สร้างใบหน้าใหม่">
            <input type="checkbox" checked={s.skinSmooth} disabled={running} onChange={(e) => set({ skinSmooth: e.target.checked })} /> ปรับผิวหน้าให้เนียน (ในเครื่อง ไม่สร้างหน้าใหม่)
          </label>
          <Field label="ขยาย / ปรับชัดด้วย AI (ในเครื่อง)">
            {seg(s.enlarge, [
              ['none', 'ไม่ใช้'],
              ['sharpen', 'ปรับชัด (ไม่ขยาย)'],
              ['x2', 'ขยาย ×2'],
              ['x4', 'ขยาย ×4'],
            ], (v) => set({ enlarge: v }))}
          </Field>
          {s.enlarge !== 'none' && (
            <Field label={`ความแรง AI ${Math.round(s.aiStrength * 100)}% (ภาพบุคคลแนะนำ 50–60%)`}>
              <input type="range" min={20} max={100} value={Math.round(s.aiStrength * 100)} disabled={running} onChange={(e) => set({ aiStrength: Number(e.target.value) / 100 })} />
            </Field>
          )}
          <Field label="ตัดฉากหลัง">
            {seg(s.removeBg, [
              ['none', 'ไม่ตัด'],
              ['ai', 'ตัดคนด้วย AI (ในเครื่อง)'],
              ['color', 'ตัดพื้นสีเรียบ'],
            ], (v) => set({ removeBg: v }))}
          </Field>
          <div className="row">
            <Field label="ย่อด้านยาวไม่เกิน (px, 0 = ไม่ย่อ)">
              <NumberInput value={s.maxSide} min={0} max={30000} step={100} digits={0} disabled={running} onChange={(v) => set({ maxSide: Math.max(0, Math.round(v)) })} />
            </Field>
            <Field label="DPI ในไฟล์">
              <select value={s.dpi} disabled={running} onChange={(e) => set({ dpi: Number(e.target.value) })}>
                {[72, 100, 150, 300].map((d) => (
                  <option key={d} value={d}>
                    {d} DPI
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="row">
            <Field label="ไฟล์ผลลัพธ์">
              {seg(s.format, [
                ['png', 'PNG'],
                ['jpg', 'JPG'],
              ], (v) => set({ format: v }))}
            </Field>
            {s.format === 'jpg' && (
              <Field label={`คุณภาพ JPG ${s.jpegQuality}`}>
                <input type="range" min={60} max={100} value={s.jpegQuality} disabled={running} onChange={(e) => set({ jpegQuality: Number(e.target.value) })} />
              </Field>
            )}
            <Field label="ต่อท้ายชื่อไฟล์">
              <input type="text" value={s.suffix} maxLength={30} disabled={running} onChange={(e) => set({ suffix: e.target.value })} />
            </Field>
          </div>
          {warnings.map((w) => (
            <p key={w} className="muted small warn-text">
              ⚠ {w}
            </p>
          ))}
          <p className="muted small">
            ทุกขั้นตอนทำในเครื่อง (แอปเดสก์ท็อป) หรือบนเซิร์ฟเวอร์ของร้าน (เว็บ ต้องเข้าสู่ระบบ — ยกเว้นย่อ/แปลงไฟล์อย่างเดียวทำในเบราว์เซอร์) ไม่ส่งรูปให้ผู้ให้บริการ AI ภายนอก ไม่มีค่าใช้จ่าย · AI ขยายได้กับภาพไม่เกิน 4 ล้านพิกเซล ภาพที่ใหญ่กว่าจะแจ้งผิดพลาดเป็นรายภาพ · ไฟล์ต้นฉบับไม่ถูกแก้ไข
          </p>
        </div>
      </div>
    </Modal>
  );
}
