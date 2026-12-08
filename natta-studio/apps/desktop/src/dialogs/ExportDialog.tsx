import { useEffect, useMemo, useState } from 'react';
import { preflight, hasBlockingIssues, hasCutLayers, type PreflightIssue } from '@natta/shared';
import { Modal, Field, NumberInput } from '../components/ui';
import { useApp, activeTab, reportError } from '../store/app';
import { exportDocument, exportLayers, exportPixelInfo, ensureDocumentFonts, browserCanStitch, type ExportFormat } from '../editor/export';
import { fonts } from '../editor/fonts';
import { bridge } from '../lib/platform';
import { api } from '../lib/api';
import { pickFile } from '../lib/platform';

const FORMATS: Array<{ id: ExportFormat; label: string; note: string }> = [
  { id: 'png', label: 'PNG', note: 'ภาพ RGB ไม่สูญเสียคุณภาพ รองรับพื้นโปร่งใส' },
  { id: 'jpg', label: 'JPG', note: 'ไฟล์เล็ก RGB หรือ CMYK' },
  { id: 'tiff', label: 'TIFF', note: 'สำหรับโรงพิมพ์ RGB หรือ CMYK (บีบอัด LZW)' },
  { id: 'pdf', label: 'PDF', note: 'PDF ภาพความละเอียดตาม DPI + TrimBox/BleedBox + เส้นตัด (เนื้อหาเป็นภาพ ไม่ใช่เวกเตอร์)' },
  { id: 'svg', label: 'SVG', note: 'ข้อความและรูปทรงเป็นเวกเตอร์จริง ฝังฟอนต์ · รูปถ่ายฝังเป็นภาพ (ไม่ใช่เวกเตอร์)' },
];

export function ExportDialog() {
  const close = useApp((s) => s.closeDialog);
  const setProgress = useApp((s) => s.setProgress);
  const setBusy = useApp((s) => s.setBusy);
  const tab = activeTab();
  const ed = tab?.controller;
  const doc = useMemo(() => ed?.getDocument(), [ed]);
  const [format, setFormat] = useState<ExportFormat>('jpg');
  const [dpi, setDpi] = useState(doc?.size.dpi ?? 150);
  const [bleed, setBleed] = useState(true);
  const [transparent, setTransparent] = useState(false);
  const [cmyk, setCmyk] = useState(false);
  const [quality, setQuality] = useState(95);
  const [cropMarks, setCropMarks] = useState(true);
  const hasCut = useMemo(() => (doc ? hasCutLayers(doc) : false), [doc]);
  const [cutSpot, setCutSpot] = useState(true);
  const [icc, setIcc] = useState<{ path?: string; assetId?: string; label: string } | null>(null);
  const [issues, setIssues] = useState<PreflightIssue[] | null>(null);
  const [running, setRunning] = useState(false);
  const engineAvailable = !!bridge || !!useApp.getState().user;

  useEffect(() => {
    if (!doc || !ed) return;
    let alive = true;
    void ensureDocumentFonts(doc).then(() => {
      if (!alive) return;
      setIssues(preflight(doc, { exportDpi: dpi, availableFonts: fonts.available(), renderedTexts: ed.renderedTexts() }));
    });
    return () => {
      alive = false;
    };
  }, [doc, ed, dpi]);

  if (!doc || !ed || !tab) return null;
  const info = exportPixelInfo(doc, dpi, bleed || format === 'pdf');
  const blocking = issues ? hasBlockingIssues(issues) : false;
  const cmykAllowed = format === 'jpg' || format === 'tiff' || format === 'pdf';
  // ไม่มี engine (เว็บ + ไม่ได้เข้าสู่ระบบ): ทำได้เฉพาะ PNG/JPG RGB ที่เบราว์เซอร์ประกอบไหว และ SVG
  const browserOnlyOk = format === 'svg' || ((format === 'png' || format === 'jpg') && !(cmyk && cmykAllowed) && browserCanStitch(info.width, info.height));
  const canExport = engineAvailable || browserOnlyOk;
  const baseName = [tab.meta.jobNo, doc.name].filter(Boolean).join(' ').replace(/[\\/:*?"<>|]+/g, '_') || 'งานออกแบบ';

  const chooseIcc = async () => {
    try {
      if (bridge) {
        const r = await bridge.pickIccProfile();
        if (r) setIcc({ path: r.path, label: r.description });
      } else {
        const [f] = await pickFile('.icc,.icm');
        if (!f) return;
        const a = await api.uploadAsset(f, 'icc');
        setIcc({ assetId: a.id, label: a.name });
      }
    } catch (e) {
      reportError(e, 'ICC Profile');
    }
  };

  const run = async () => {
    if (blocking && !confirm('พบปัญหาที่ต้องแก้ไขก่อนส่งออก (สีแดง) ต้องการส่งออกต่อหรือไม่?')) return;
    setRunning(true);
    setBusy('กำลังส่งออกไฟล์…');
    try {
      const r = await exportDocument(ed.getDocument(), {
        format,
        dpi,
        includeBleed: bleed,
        transparent,
        colorMode: cmyk && cmykAllowed ? 'cmyk' : 'rgb',
        jpegQuality: quality,
        cropMarks,
        cutContour: hasCut && cutSpot,
        iccPath: icc?.path ?? null,
        iccAssetId: icc?.assetId ?? null,
        fileName: baseName,
        onProgress: (done, total, label) => setProgress({ done, total, label }),
      });
      if (r) {
        useApp
          .getState()
          .toast('success', format === 'svg' ? `ส่งออก SVG แล้ว${r.path ? `: ${r.path}` : ''}` : `ส่งออกแล้ว ${r.width.toLocaleString()}×${r.height.toLocaleString()} px · ${r.colorSpace.toUpperCase()} · ${r.tiles} ชิ้น${r.path ? ` · ${r.path}` : ''}`);
        close();
      }
    } catch (e) {
      reportError(e, 'ส่งออกไม่สำเร็จ');
    } finally {
      setRunning(false);
      setBusy(null);
      setProgress(null);
    }
  };

  const runLayers = async () => {
    setRunning(true);
    setBusy('กำลังส่งออกแยกเลเยอร์…');
    try {
      const r = await exportLayers(ed.getDocument(), dpi, baseName, (done, total, label) => setProgress({ done, total, label }));
      if (r.count) useApp.getState().toast('success', `ส่งออก ${r.count} เลเยอร์เป็น PNG โปร่งใส${r.folder ? ` ที่ ${r.folder}` : ''}`);
    } catch (e) {
      reportError(e, 'ส่งออกเลเยอร์ไม่สำเร็จ');
    } finally {
      setRunning(false);
      setBusy(null);
      setProgress(null);
    }
  };

  return (
    <Modal
      title="ส่งออกไฟล์งานพิมพ์"
      onClose={() => !running && close()}
      width={820}
      footer={
        <>
          <button className="btn" disabled={running} onClick={() => void runLayers()} title="ส่งออกแต่ละเลเยอร์เป็นไฟล์ PNG โปร่งใสแยกกัน">
            ส่งออกแยกเลเยอร์ (PNG)
          </button>
          <span className="spacer" />
          <button className="btn" disabled={running} onClick={close}>
            ยกเลิก
          </button>
          <button className="btn primary" disabled={running || !canExport} onClick={() => void run()}>
            {running ? 'กำลังส่งออก…' : `ส่งออก ${format.toUpperCase()}`}
          </button>
        </>
      }
    >
      <div className="export">
        <div className="export-options">
          <Field label="รูปแบบไฟล์">
            <div className="format-list">
              {FORMATS.map((f) => (
                <label key={f.id} className={`format ${format === f.id ? 'on' : ''}`}>
                  <input type="radio" name="fmt" checked={format === f.id} onChange={() => setFormat(f.id)} />
                  <b>{f.label}</b>
                  <span className="muted small">{f.note}</span>
                </label>
              ))}
            </div>
          </Field>
          {format !== 'svg' && (
            <div className="grid2">
              <Field label="ความละเอียด (DPI)" inline>
                <NumberInput value={dpi} min={72} max={1200} digits={0} onChange={setDpi} />
              </Field>
              <div className="row tight">
                {[72, 100, 150, 300].map((d) => (
                  <button key={d} className={`btn tiny ${dpi === d ? 'primary' : ''}`} onClick={() => setDpi(d)}>
                    {d}
                  </button>
                ))}
              </div>
            </div>
          )}
          <label className="check">
            <input type="checkbox" checked={bleed || format === 'pdf'} disabled={format === 'pdf'} onChange={(e) => setBleed(e.target.checked)} /> รวมระยะตัดตก ({doc.bleedMm} มม. ต่อด้าน)
          </label>
          {format === 'png' && (
            <label className="check">
              <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} /> พื้นหลังโปร่งใส (ไม่รวมสีพื้นหลังงาน)
            </label>
          )}
          {(format === 'jpg' || format === 'pdf') && (
            <Field label={`คุณภาพ JPEG (${quality})`}>
              <input type="range" min={60} max={100} value={quality} onChange={(e) => setQuality(Number(e.target.value))} />
            </Field>
          )}
          {format === 'pdf' && (
            <label className="check">
              <input type="checkbox" checked={cropMarks} onChange={(e) => setCropMarks(e.target.checked)} /> ใส่เส้นตัด (Crop marks)
            </label>
          )}
          {format === 'pdf' && hasCut && (
            <>
              <label className="check">
                <input type="checkbox" checked={cutSpot} onChange={(e) => setCutSpot(e.target.checked)} /> เส้นไดคัทเป็นสี spot "CutContour" (เวกเตอร์ ไม่พิมพ์ลงภาพ)
              </label>
              <div className="muted small">{cutSpot ? 'เลเยอร์ชื่อ CutContour… จะเป็นเส้นเวกเตอร์ 0.25 pt สี spot CutContour (แสดงเป็นบานเย็น) แบบ overprint สำหรับเครื่องตัด/RIP — ภาพพิมพ์ไม่มีเส้นนี้' : 'เส้นไดคัทจะถูกพิมพ์ลงในภาพด้วย'}</div>
            </>
          )}
          {cmykAllowed && (
            <div className="cmyk-box">
              <label className="check">
                <input type="checkbox" checked={cmyk} disabled={!engineAvailable} onChange={(e) => setCmyk(e.target.checked)} /> แปลงเป็น CMYK
              </label>
              {!engineAvailable && <div className="muted small">CMYK ต้องใช้แอปเดสก์ท็อปหรือเข้าสู่ระบบเซิร์ฟเวอร์ (แปลงด้วย libvips + LittleCMS)</div>}
              {cmyk && (
                <>
                  <div className="row">
                    <span className="small">ICC Profile: {icc ? icc.label : 'โปรไฟล์ CMYK ทั่วไปของ libvips (ไม่ใช่มาตรฐานโรงพิมพ์)'}</span>
                  </div>
                  <div className="row">
                    <button className="btn small" onClick={() => void chooseIcc()}>
                      เลือกไฟล์ ICC ของโรงพิมพ์…
                    </button>
                    {icc && (
                      <button className="btn small" onClick={() => setIcc(null)}>
                        ใช้ค่าเริ่มต้น
                      </button>
                    )}
                  </div>
                  <div className="muted small">เพื่อสีที่ตรงกับเครื่องพิมพ์ ควรใช้ ICC ที่โรงพิมพ์ให้มา (เช่น FOGRA39, Japan Color 2001) และพิมพ์ทดสอบก่อนผลิตจริง</div>
                </>
              )}
            </div>
          )}
          {format !== 'svg' && (
            <div className="export-info">
              <div>
                ขนาดไฟล์: <b>{info.width.toLocaleString()} × {info.height.toLocaleString()} px</b> ({info.megapixels.toFixed(1)} ล้านพิกเซล)
              </div>
              <div>
                เรนเดอร์ {info.tiles} ชิ้น {info.tiles > 1 ? '(แบ่งชิ้นแล้วประกอบด้วย libvips)' : ''}
              </div>
              {!canExport && <div className="warn small">{format === 'tiff' || format === 'pdf' ? `${format.toUpperCase()} สร้างด้วยเครื่องยนต์งานพิมพ์ (libvips)` : 'งานขนาดนี้เกินขีดจำกัดของเบราว์เซอร์'} — ใช้แอปเดสก์ท็อป หรือเข้าสู่ระบบเซิร์ฟเวอร์</div>}
            </div>
          )}
        </div>
        <div className="preflight">
          <h3>ตรวจสอบงานก่อนพิมพ์</h3>
          {!issues && <div className="muted">กำลังตรวจสอบ…</div>}
          {issues && (
            <ul>
              {issues.map((i, k) => (
                <li
                  key={k}
                  className={`pf ${i.level}`}
                  onClick={() => {
                    if (i.layerId) {
                      ed.select([i.layerId]);
                    }
                  }}
                  title={i.layerId ? 'คลิกเพื่อเลือกเลเยอร์' : ''}
                >
                  <span className="pf-icon">{i.level === 'error' ? '⛔' : i.level === 'warning' ? '⚠' : 'ℹ'}</span>
                  {i.message}
                </li>
              ))}
            </ul>
          )}
          {issues && !blocking && <div className="ok-line">✓ ไม่พบปัญหาที่ต้องแก้ไข</div>}
        </div>
      </div>
    </Modal>
  );
}
