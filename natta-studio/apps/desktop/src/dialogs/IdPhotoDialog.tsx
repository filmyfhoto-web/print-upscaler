import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ID_PHOTO_BACKGROUNDS,
  ID_PHOTO_PAPERS,
  ID_PHOTO_SIZES,
  autoIdCrop,
  buildIdPhotoSheet,
  computeSheetLayout,
  defaultIdCrop,
  fitIdCrop,
  idPhotoDpi,
  type CutMarks,
} from '@natta/shared';
import { Modal, Field, NumberInput, ColorInput } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { assets, type StoredAsset } from '../lib/assets';
import { processAsset } from '../lib/imagetools';
import { pickFile } from '../lib/platform';

/** ตั้งค่าล่าสุดของร้าน (ขนาดรูป/กระดาษ/ฉาก) เก็บในเครื่อง */
const LS_KEY = 'natta.idphoto';
interface Saved {
  sizeId: string;
  wMm: number;
  hMm: number;
  paperId: string;
  bgId: string;
  customColor: string;
  count: number;
  gapMm: number;
  marginMm: number;
  cutMarks: CutMarks;
  /** ai = ตัดคนด้วยโมเดล MODNet (แนะนำ), color = ตัดพื้นสีเรียบ */
  cutMethod: 'ai' | 'color';
}
const DEFAULTS: Saved = {
  sizeId: '1in',
  wMm: 25,
  hMm: 30,
  paperId: '4x6',
  bgId: 'original',
  customColor: '#3F7FC4',
  count: 0,
  gapMm: 2,
  marginMm: 4,
  cutMarks: 'ticks',
  cutMethod: 'ai',
};
function loadSaved(): Saved {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(LS_KEY) ?? '{}') as Partial<Saved>) };
  } catch {
    return DEFAULTS;
  }
}

const VIEW = 420; // ขนาดพื้นที่ครอป (px)

export function IdPhotoDialog() {
  const close = useApp((s) => s.closeDialog);
  const openTab = useApp((s) => s.openTab);
  const [cfg, setCfg] = useState<Saved>(loadSaved);
  const set = (p: Partial<Saved>) => setCfg((c) => ({ ...c, ...p }));
  useEffect(() => localStorage.setItem(LS_KEY, JSON.stringify(cfg)), [cfg]);

  const [photo, setPhoto] = useState<StoredAsset | null>(null);
  const [cut, setCut] = useState<StoredAsset | null>(null);
  const [tolerance, setTolerance] = useState(32);
  const [working, setWorking] = useState<string | null>(null);
  const [center, setCenter] = useState({ x: 0, y: 0 });
  const [scale, setScale] = useState(1);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const cutImgRef = useRef<HTMLImageElement | null>(null);
  const [, setLoaded] = useState(0);
  /** จัดตำแหน่งอัตโนมัติอยู่ (ปิดเมื่อผู้ใช้ลาก/ซูมเอง) */
  const [autoPos, setAutoPos] = useState(true);
  const [autoNote, setAutoNote] = useState<string | null>(null);

  const aspect = cfg.wMm / cfg.hMm;
  const crop = photo ? fitIdCrop(photo.width, photo.height, aspect, center.x, center.y, scale) : null;
  const bgColor = cfg.bgId === 'custom' ? cfg.customColor : (ID_PHOTO_BACKGROUNDS.find((b) => b.id === cfg.bgId)?.color ?? null);
  const paper = ID_PHOTO_PAPERS.find((p) => p.id === cfg.paperId) ?? null;
  const layout = useMemo(
    () => (paper ? computeSheetLayout(cfg.wMm, cfg.hMm, paper.widthMm, paper.heightMm, { marginMm: cfg.marginMm, gapMm: cfg.gapMm, maxCount: cfg.count }) : null),
    [paper, cfg.wMm, cfg.hMm, cfg.marginMm, cfg.gapMm, cfg.count],
  );
  const dpi = crop ? idPhotoDpi(crop.width, cfg.wMm) : 0;

  const loadImg = (url: string, ref: React.MutableRefObject<HTMLImageElement | null>, onLoad?: (img: HTMLImageElement) => void) => {
    const img = new Image();
    img.onload = () => {
      ref.current = img;
      setLoaded((n) => n + 1);
      onLoad?.(img);
    };
    img.src = url;
  };

  const choose = async () => {
    const [f] = await pickFile('image/png,image/jpeg,image/webp');
    if (!f) return;
    try {
      useAsset(await assets.addLocal(f, f.name));
    } catch (e) {
      reportError(e);
    }
  };
  function useAsset(a: StoredAsset) {
    setPhoto(a);
    setCut(null);
    cutImgRef.current = null;
    const c = defaultIdCrop(a.width, a.height, aspect);
    setCenter({ x: c.x + c.width / 2, y: c.y + c.height / 2 });
    setScale(1);
    setAutoPos(true);
    setAutoNote(null);
    loadImg(a.url, imgRef);
  }
  // เปิดจาก "ทำอะไรกับภาพนี้"
  const initAsset = useApp((s) => s.dialogProps.assetId as string | undefined);
  useEffect(() => {
    if (!initAsset) return;
    void assets
      .load(initAsset)
      .then(useAsset)
      .catch((e) => reportError(e, 'เปิดรูปไม่สำเร็จ'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ค่าปัจจุบันสำหรับ callback ที่เรียกทีหลัง (เช่น ตอนโหลดภาพเสร็จ)
  const live = useRef({ photo, aspect });
  live.current = { photo, aspect };

  /** จัดกรอบอัตโนมัติจาก alpha ของภาพที่ตัดคนแล้ว */
  const applyAuto = (img: HTMLImageElement | null) => {
    const { photo: p, aspect: asp } = live.current;
    if (!img || !p) return;
    const k = Math.min(1, 400 / Math.max(img.naturalWidth, img.naturalHeight));
    const mw = Math.max(1, Math.round(img.naturalWidth * k));
    const mh = Math.max(1, Math.round(img.naturalHeight * k));
    const cv = document.createElement('canvas');
    cv.width = mw;
    cv.height = mh;
    const g = cv.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, mw, mh);
    const px = g.getImageData(0, 0, mw, mh).data;
    const mask = new Uint8Array(mw * mh);
    for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3]!;
    const c = autoIdCrop(mask, mw, mh, p.width, p.height, asp);
    if (!c) {
      setAutoNote('หาตำแหน่งคนในรูปไม่เจอ — จัดตำแหน่งเองได้');
      return;
    }
    const max = defaultIdCrop(p.width, p.height, asp);
    setCenter({ x: c.x + c.width / 2, y: c.y + c.height / 2 });
    setScale(c.height / max.height);
    setAutoNote('จัดตำแหน่งอัตโนมัติแล้ว (ประมาณจากรูปร่างศีรษะ) — ลาก/ซูมปรับได้');
  };

  // ตัดฉากหลัง: AI ตัดคน (MODNet ในเครื่อง/เซิร์ฟเวอร์ของร้าน ไม่ส่งออกภายนอก) หรือ ตัดพื้นสีเรียบ
  const runCut = async (method = cfg.cutMethod, tol = tolerance) => {
    if (!photo) return;
    setWorking(method === 'ai' ? 'กำลังตัดคนออกจากฉากด้วย AI…' : 'กำลังตัดฉากหลัง…');
    try {
      const ops = method === 'ai' ? [{ op: 'removeBackgroundAi' as const }] : [{ op: 'removeBackgroundColor' as const, tolerance: tol, feather: 1.2 }];
      const out = await processAsset(photo.id, ops, `${photo.name.replace(/\.[^.]+$/, '')}-ตัดฉาก.png`);
      setCut(out);
      loadImg(out.url, cutImgRef, (img) => {
        if (method === 'ai' && autoPosRef.current) applyAuto(img);
      });
    } catch (e) {
      setCut(null);
      cutImgRef.current = null;
      reportError(e, 'ตัดฉากหลังไม่สำเร็จ');
    } finally {
      setWorking(null);
    }
  };
  const autoPosRef = useRef(autoPos);
  autoPosRef.current = autoPos;
  // AI: ตัดทันทีที่เลือกรูป (ใช้ทั้งเปลี่ยนฉากและจัดตำแหน่งอัตโนมัติ) / สีเรียบ: ตัดเมื่อเลือกสีฉาก
  const needCut = cfg.cutMethod === 'ai' || !!bgColor;
  useEffect(() => {
    if (photo && needCut && !working) void runCut();
  }, [photo, cfg.cutMethod, needCut]); // eslint-disable-line react-hooks/exhaustive-deps
  // เปลี่ยนขนาดรูประหว่างจัดอัตโนมัติ → จัดใหม่
  useEffect(() => {
    if (autoPos && cfg.cutMethod === 'ai') applyAuto(cutImgRef.current);
  }, [aspect]); // eslint-disable-line react-hooks/exhaustive-deps
  const manual = () => {
    if (autoPos) {
      setAutoPos(false);
      setAutoNote(null);
    }
  };

  // ----- พื้นที่ครอป -----
  const cropCanvas = useRef<HTMLCanvasElement>(null);
  const fitScale = photo ? Math.min(VIEW / photo.width, VIEW / photo.height) : 1;
  const offX = photo ? (VIEW - photo.width * fitScale) / 2 : 0;
  const offY = photo ? (VIEW - photo.height * fitScale) / 2 : 0;
  useEffect(() => {
    const cv = cropCanvas.current;
    const img = imgRef.current;
    if (!cv || !img || !photo || !crop) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = VIEW * dpr;
    cv.height = VIEW * dpr;
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#E8ECF0';
    g.fillRect(0, 0, VIEW, VIEW);
    g.drawImage(img, offX, offY, photo.width * fitScale, photo.height * fitScale);
    const r = { x: offX + crop.x * fitScale, y: offY + crop.y * fitScale, w: crop.width * fitScale, h: crop.height * fitScale };
    // มืดนอกกรอบ
    g.fillStyle = 'rgba(16,42,67,0.55)';
    g.fillRect(0, 0, VIEW, r.y);
    g.fillRect(0, r.y + r.h, VIEW, VIEW - r.y - r.h);
    g.fillRect(0, r.y, r.x, r.h);
    g.fillRect(r.x + r.w, r.y, VIEW - r.x - r.w, r.h);
    g.strokeStyle = '#FFFFFF';
    g.lineWidth = 1.5;
    g.strokeRect(r.x, r.y, r.w, r.h);
    // เส้นช่วยวางใบหน้า (แนวทางเท่านั้น — ตรวจข้อกำหนดของหน่วยงานอีกครั้ง)
    g.setLineDash([5, 4]);
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.beginPath();
    g.moveTo(r.x + r.w / 2, r.y);
    g.lineTo(r.x + r.w / 2, r.y + r.h);
    g.stroke();
    g.beginPath();
    g.ellipse(r.x + r.w / 2, r.y + r.h * 0.45, r.w * 0.3, r.h * 0.33, 0, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  });

  const drag = useRef<{ sx: number; sy: number; cx: number; cy: number } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    manual();
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { sx: e.clientX, sy: e.clientY, cx: crop ? crop.x + crop.width / 2 : center.x, cy: crop ? crop.y + crop.height / 2 : center.y };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const d = drag.current;
    setCenter({ x: d.cx + (e.clientX - d.sx) / fitScale, y: d.cy + (e.clientY - d.sy) / fitScale });
  };
  const onUp = () => {
    if (drag.current && crop) setCenter({ x: crop.x + crop.width / 2, y: crop.y + crop.height / 2 });
    drag.current = null;
  };
  const onWheel = (e: React.WheelEvent) => {
    manual();
    setScale((s) => Math.min(1, Math.max(0.1, s * (e.deltaY > 0 ? 1.05 : 0.95))));
  };

  // ----- ตัวอย่างรูปสำเร็จ -----
  const prevCanvas = useRef<HTMLCanvasElement>(null);
  const PH = 180;
  const PW = Math.round(PH * aspect);
  useEffect(() => {
    const cv = prevCanvas.current;
    if (!cv || !crop) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = PW * dpr;
    cv.height = PH * dpr;
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, PW, PH);
    const img = bgColor && cutImgRef.current ? cutImgRef.current : imgRef.current;
    if (!img) return;
    if (bgColor) {
      g.fillStyle = bgColor;
      g.fillRect(0, 0, PW, PH);
    }
    g.drawImage(img, crop.x, crop.y, crop.width, crop.height, 0, 0, PW, PH);
  });

  const create = () => {
    if (!photo || !crop) return;
    if (bgColor && !cut) return reportError(new Error('ยังตัดฉากหลังไม่เสร็จ'));
    const src = bgColor && cut ? cut : photo;
    const sizeLabel = ID_PHOTO_SIZES.find((s) => s.id === cfg.sizeId)?.label ?? `${cfg.wMm}×${cfg.hMm} มม.`;
    try {
      const { doc } = buildIdPhotoSheet({
        name: `รูปติดบัตร ${sizeLabel}`,
        src: `asset:${src.id}`,
        naturalWidth: src.width,
        naturalHeight: src.height,
        crop,
        photoWidthMm: cfg.wMm,
        photoHeightMm: cfg.hMm,
        paper,
        background: bgColor,
        cutMarks: cfg.cutMarks,
        sheet: { marginMm: cfg.marginMm, gapMm: cfg.gapMm, maxCount: cfg.count },
      });
      openTab(doc);
      close();
    } catch (e) {
      reportError(e);
    }
  };

  const pickSize = (id: string) => {
    const s = ID_PHOTO_SIZES.find((x) => x.id === id);
    set(s ? { sizeId: id, wMm: s.widthMm, hMm: s.heightMm } : { sizeId: 'custom' });
  };

  return (
    <Modal
      title="รูปติดบัตร"
      onClose={close}
      width={920}
      footer={
        <>
          <span className="muted small">
            {working ??
              (layout
                ? layout.count
                  ? `ได้ ${layout.count} รูปต่อแผ่น ${paper?.label} — แก้ไข/ส่งออกต่อในเอดิเตอร์ได้`
                  : 'กระดาษเล็กเกินไปสำหรับรูปขนาดนี้'
                : 'ไฟล์ 1 รูปขนาดพอดีรูป')}
          </span>
          <span className="spacer" />
          <button className="btn" onClick={close}>
            ยกเลิก
          </button>
          <button className="btn primary" disabled={!photo || !!working || (layout !== null && !layout.count)} onClick={create}>
            สร้างแผ่นรูปติดบัตร
          </button>
        </>
      }
    >
      <div className="idphoto">
        <div className="idphoto-crop">
          {photo ? (
            <>
              <canvas
                ref={cropCanvas}
                style={{ width: VIEW, height: VIEW, cursor: 'move', touchAction: 'none' }}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onWheel={onWheel}
                aria-label="พื้นที่ครอปรูป"
              />
              <Field label="ซูม (ลากรูปเพื่อเลื่อนตำแหน่ง)">
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={Math.round(scale * 100)}
                  onChange={(e) => {
                    manual();
                    setScale(Number(e.target.value) / 100);
                  }}
                />
              </Field>
              <div className="row">
                <button className="btn" onClick={() => void choose()}>
                  เปลี่ยนรูป
                </button>
                {cfg.cutMethod === 'ai' && (
                  <button
                    className="btn"
                    disabled={!cutImgRef.current || !!working}
                    onClick={() => {
                      setAutoPos(true);
                      applyAuto(cutImgRef.current);
                    }}
                  >
                    จัดตำแหน่งอัตโนมัติ
                  </button>
                )}
                <span className={`small ${dpi < 250 ? 'warn-text' : 'muted'}`}>
                  ความละเอียด {dpi} DPI {dpi < 250 ? '— ต่ำ รูปอาจไม่คม (ใช้รูปที่ใหญ่กว่านี้ หรือซูมออก)' : ''}
                </span>
              </div>
              {autoNote && <p className="small">{autoNote}</p>}
              <p className="muted small">เส้นประเป็นแนวช่วยวางใบหน้า — ตรวจข้อกำหนดของหน่วยงานก่อนพิมพ์</p>
            </>
          ) : (
            <div className="idphoto-empty">
              <button className="btn primary" onClick={() => void choose()}>
                เลือกรูปถ่าย
              </button>
              <p className="muted small">รูปหน้าตรง พื้นหลังสีเรียบ จะตัดฉากหลังได้ดีที่สุด</p>
            </div>
          )}
        </div>

        <div className="idphoto-side">
          <Field label="ขนาดรูป">
            <select value={cfg.sizeId} onChange={(e) => pickSize(e.target.value)}>
              {ID_PHOTO_SIZES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label} ({s.widthMm}×{s.heightMm} มม.)
                </option>
              ))}
              <option value="custom">กำหนดเอง</option>
            </select>
          </Field>
          <div className="grid2">
            <Field label="กว้าง (มม.)">
              <NumberInput value={cfg.wMm} min={10} max={200} onChange={(v) => set({ wMm: v, sizeId: 'custom' })} />
            </Field>
            <Field label="สูง (มม.)">
              <NumberInput value={cfg.hMm} min={10} max={200} onChange={(v) => set({ hMm: v, sizeId: 'custom' })} />
            </Field>
          </div>
          <p className="muted small">ขนาด "นิ้ว" ของแต่ละหน่วยงานไม่เท่ากัน แก้เป็นขนาดของร้านได้ ระบบจะจำค่าล่าสุดไว้</p>

          <Field label="ฉากหลัง">
            <div className="seg">
              {ID_PHOTO_BACKGROUNDS.map((b) => (
                <button key={b.id} className={cfg.bgId === b.id ? 'on' : ''} onClick={() => set({ bgId: b.id })}>
                  {b.color && <span className="mini-swatch" style={{ background: b.color }} />}
                  {b.label}
                </button>
              ))}
              <button className={cfg.bgId === 'custom' ? 'on' : ''} onClick={() => set({ bgId: 'custom' })}>
                สีอื่น
              </button>
            </div>
          </Field>
          {cfg.bgId === 'custom' && <ColorInput value={cfg.customColor} onChange={(c) => set({ customColor: c })} />}
          <Field label="วิธีตัดฉากหลัง">
            <div className="seg">
              <button
                className={cfg.cutMethod === 'ai' ? 'on' : ''}
                onClick={() => {
                  setCut(null);
                  cutImgRef.current = null;
                  set({ cutMethod: 'ai' });
                }}
              >
                AI ตัดคน (แนะนำ)
              </button>
              <button
                className={cfg.cutMethod === 'color' ? 'on' : ''}
                onClick={() => {
                  setCut(null);
                  cutImgRef.current = null;
                  set({ cutMethod: 'color' });
                }}
              >
                ตัดพื้นสีเรียบ
              </button>
            </div>
          </Field>
          {cfg.cutMethod === 'ai' ? (
            <p className="muted small">
              ตัดคนด้วยโมเดล AI ที่รันบนเครื่อง/เซิร์ฟเวอร์ของร้าน (ไม่ส่งรูปออกภายนอก ไม่มีค่าใช้จ่าย) ใบหน้าเป็นพิกเซลเดิม 100% ครั้งแรกต้องดาวน์โหลดโมเดล ~26 MB
            </p>
          ) : (
            bgColor &&
            photo && (
              <Field label={`ความไวการตัดฉาก: ${tolerance}`} hint="ตัดได้เฉพาะพื้นหลังสีเรียบ — ถ้ากินเข้าเสื้อผ้า/ผม ให้ลดค่า ถ้าเหลือขอบฉากเดิม ให้เพิ่มค่า">
                <div className="row">
                  <input type="range" min={8} max={80} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} />
                  <button className="btn small" disabled={!!working} onClick={() => void runCut('color')}>
                    ตัดใหม่
                  </button>
                </div>
              </Field>
            )
          )}

          <div className="idphoto-preview">
            {photo ? <canvas ref={prevCanvas} style={{ width: PW, height: PH }} aria-label="ตัวอย่างรูป" /> : <div className="muted small">ตัวอย่างรูปจะแสดงที่นี่</div>}
          </div>

          <Field label="กระดาษ">
            <select value={cfg.paperId} onChange={(e) => set({ paperId: e.target.value })}>
              {ID_PHOTO_PAPERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="single">ไม่จัดแผ่น (ไฟล์ 1 รูป)</option>
            </select>
          </Field>
          {paper && (
            <>
              <div className="grid2">
                <Field label="จำนวนรูป (0 = เต็มแผ่น)">
                  <NumberInput value={cfg.count} min={0} max={200} digits={0} onChange={(v) => set({ count: v })} />
                </Field>
                <Field label="ระยะห่าง (มม.)">
                  <NumberInput value={cfg.gapMm} min={0} max={20} onChange={(v) => set({ gapMm: v })} />
                </Field>
                <Field label="ขอบกระดาษ (มม.)">
                  <NumberInput value={cfg.marginMm} min={0} max={30} onChange={(v) => set({ marginMm: v })} />
                </Field>
                <Field label="เส้นตัด">
                  <select value={cfg.cutMarks} onChange={(e) => set({ cutMarks: e.target.value as CutMarks })}>
                    <option value="ticks">ขีดที่ขอบกระดาษ</option>
                    <option value="outline">เส้นรอบรูป</option>
                    <option value="none">ไม่มี</option>
                  </select>
                </Field>
              </div>
              {layout && layout.count > 0 && (
                <span className="muted small">
                  {layout.cols} คอลัมน์ × {layout.rows} แถว · กระดาษ{layout.paperWidthMm > layout.paperHeightMm ? 'แนวนอน' : 'แนวตั้ง'}
                </span>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
