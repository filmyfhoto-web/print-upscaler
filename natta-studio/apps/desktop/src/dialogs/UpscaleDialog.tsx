import { useEffect, useRef, useState } from 'react';
import {
  PRINT_PHOTO_SIZES,
  buildUpscaledPrintDocument,
  clampUpscaleStrength,
  defaultUpscaleStrength,
  maxUpscaleStrength,
  planPrintUpscale,
  upscaledSize,
  type PrintFit,
} from '@natta/shared';
import { Modal, Field, NumberInput } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { assets, type StoredAsset } from '../lib/assets';
import { processAsset } from '../lib/imagetools';
import { pickFile } from '../lib/platform';

/** ภาพใหญ่กว่านี้ AI ไม่ขยาย (ตรงกับค่าเริ่มต้นของ engine: NATTA_AI_UPSCALE_MAX_MP) */
const AI_MAX_MP = 4;
const VIEW = 440;

const LS_KEY = 'natta.upscale';
interface Saved {
  /** 'factor' = ขยายตามอัตรา, 'custom' = กำหนดขนาดเอง, อื่น ๆ = id ของ PRINT_PHOTO_SIZES */
  sizeId: string;
  wMm: number;
  hMm: number;
  factor: number;
  dpi: number;
  fit: PrintFit;
  method: 'ai' | 'lanczos';
  strength: number;
  preserve: boolean;
}
const DEFAULTS: Saved = { sizeId: 'a4', wMm: 210, hMm: 297, factor: 2, dpi: 300, fit: 'cover', method: 'ai', strength: 0.5, preserve: true };
function loadSaved(): Saved {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(LS_KEY) ?? '{}') as Partial<Saved>) };
  } catch {
    return DEFAULTS;
  }
}

/** Photo Studio → ขยายภาพ: เลือกรูป → ขนาดพิมพ์ → ขยาย (AI/Lanczos) → เทียบก่อน/หลัง → สร้างงานพิมพ์ */
export function UpscaleDialog() {
  const close = useApp((s) => s.closeDialog);
  const openTab = useApp((s) => s.openTab);
  const [cfg, setCfg] = useState<Saved>(loadSaved);
  const set = (p: Partial<Saved>) => setCfg((c) => ({ ...c, ...p }));
  useEffect(() => localStorage.setItem(LS_KEY, JSON.stringify(cfg)), [cfg]);

  const [photo, setPhoto] = useState<StoredAsset | null>(null);
  const [result, setResult] = useState<{ asset: StoredAsset; key: string } | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [split, setSplit] = useState(0.5);
  const [zoom, setZoom] = useState<'fit' | '1:1'>('fit');
  const [pan, setPan] = useState({ x: 0.5, y: 0.35 });
  const imgRef = useRef<HTMLImageElement | null>(null);
  const outRef = useRef<HTMLImageElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [, setLoaded] = useState(0);

  const byFactor = cfg.sizeId === 'factor';
  const paper = cfg.sizeId === 'custom' ? { widthMm: cfg.wMm, heightMm: cfg.hMm } : PRINT_PHOTO_SIZES.find((p) => p.id === cfg.sizeId);
  const plan = photo && !byFactor && paper ? planPrintUpscale(photo.width, photo.height, paper, cfg.dpi, cfg.fit) : null;
  const scale = byFactor ? cfg.factor : (plan?.scale ?? 1);
  const out = photo ? upscaledSize(photo.width, photo.height, scale) : null;
  const tooBigForAi = !!photo && photo.width * photo.height > AI_MAX_MP * 1e6;
  const method = tooBigForAi ? 'lanczos' : cfg.method;
  const strength = clampUpscaleStrength(cfg.strength, cfg.preserve);
  const key = photo ? `${photo.id}|${scale}|${method}|${method === 'ai' ? strength : ''}` : '';
  const current = result && result.key === key ? result.asset : null;

  const loadImg = (url: string, ref: React.MutableRefObject<HTMLImageElement | null>) => {
    const img = new Image();
    img.onload = () => {
      ref.current = img;
      setLoaded((n) => n + 1);
    };
    img.src = url;
  };

  const choose = async () => {
    const [f] = await pickFile('image/png,image/jpeg,image/webp');
    if (!f) return;
    try {
      const a = await assets.addLocal(f, f.name);
      setPhoto(a);
      setResult(null);
      outRef.current = null;
      imgRef.current = null;
      loadImg(a.url, imgRef);
    } catch (e) {
      reportError(e, 'เปิดรูปไม่สำเร็จ');
    }
  };

  const run = async () => {
    if (!photo || scale <= 1) return;
    setWorking(method === 'ai' ? `กำลังขยายด้วย AI ×${scale}… (ภาพใหญ่อาจใช้เวลาหลายนาที)` : `กำลังขยาย ×${scale}…`);
    try {
      const ops = method === 'ai' ? [{ op: 'upscaleAi' as const, scale, strength }] : [{ op: 'upscale' as const, factor: scale }];
      const a = await processAsset(photo.id, ops, `${photo.name.replace(/\.[^.]+$/, '')}-ขยาย×${scale}.png`);
      setResult({ asset: a, key });
      outRef.current = null;
      loadImg(a.url, outRef);
      setZoom('1:1');
    } catch (e) {
      reportError(e, 'ขยายภาพไม่สำเร็จ');
    } finally {
      setWorking(null);
    }
  };

  // ----- ภาพเทียบก่อน/หลัง -----
  useEffect(() => {
    const cv = canvas.current;
    const img = imgRef.current;
    if (!cv || !img || !photo) return;
    const after = current ? outRef.current : null;
    const dpr = window.devicePixelRatio || 1;
    cv.width = VIEW * dpr;
    cv.height = VIEW * dpr;
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#E8ECF0';
    g.fillRect(0, 0, VIEW, VIEW);
    // ขนาดภาพผลลัพธ์ (พิกเซล) — ทั้งก่อน/หลังวาดในพิกัดเดียวกัน
    const OW = after ? after.naturalWidth : photo.width * scale;
    const OH = after ? after.naturalHeight : photo.height * scale;
    const k = zoom === 'fit' ? Math.min(VIEW / OW, VIEW / OH) : 1 / dpr; // 1:1 = 1 พิกเซลจอจริงต่อ 1 พิกเซลภาพ
    const dw = OW * k;
    const dh = OH * k;
    const ox = dw <= VIEW ? (VIEW - dw) / 2 : -(dw - VIEW) * pan.x;
    const oy = dh <= VIEW ? (VIEW - dh) / 2 : -(dh - VIEW) * pan.y;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    const sx = after ? VIEW * split : VIEW;
    g.save();
    g.beginPath();
    g.rect(0, 0, sx, VIEW);
    g.clip();
    g.drawImage(img, ox, oy, dw, dh);
    g.restore();
    if (after) {
      g.save();
      g.beginPath();
      g.rect(sx, 0, VIEW - sx, VIEW);
      g.clip();
      g.drawImage(after, ox, oy, dw, dh);
      g.restore();
      g.fillStyle = '#FFFFFF';
      g.fillRect(sx - 1, 0, 2, VIEW);
      g.font = '600 12px "Noto Sans Thai", sans-serif';
      const tag = (t: string, x: number) => {
        const w = g.measureText(t).width + 12;
        g.fillStyle = 'rgba(16,42,67,0.75)';
        g.fillRect(x, 8, w, 20);
        g.fillStyle = '#FFFFFF';
        g.fillText(t, x + 6, 22);
        return w;
      };
      tag('ก่อน', 8);
      const t = method === 'ai' ? `AI ${Math.round(strength * 100)}%` : 'Lanczos';
      tag(t, VIEW - g.measureText(t).width - 20);
    }
  });

  const drag = useRef<{ x: number; y: number; pan: { x: number; y: number }; mode: 'pan' | 'split' } | null>(null);
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const nearSplit = current && Math.abs(e.clientX - r.left - VIEW * split) < 12;
    drag.current = { x: e.clientX, y: e.clientY, pan, mode: nearSplit || zoom === 'fit' ? 'split' : 'pan' };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (drag.current.mode === 'split' && current) setSplit(Math.min(1, Math.max(0, (e.clientX - r.left) / VIEW)));
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (d.mode === 'split') {
      if (current) setSplit(Math.min(1, Math.max(0, (e.clientX - r.left) / VIEW)));
      return;
    }
    const after = outRef.current;
    const dpr = window.devicePixelRatio || 1;
    const OW = (after?.naturalWidth ?? (photo?.width ?? 1) * scale) / dpr;
    const OH = (after?.naturalHeight ?? (photo?.height ?? 1) * scale) / dpr;
    setPan({
      x: Math.min(1, Math.max(0, d.pan.x - (e.clientX - d.x) / Math.max(1, OW - VIEW))),
      y: Math.min(1, Math.max(0, d.pan.y - (e.clientY - d.y) / Math.max(1, OH - VIEW))),
    });
  };
  const onUp = () => (drag.current = null);

  const create = () => {
    if (!photo) return;
    const src = scale > 1 ? current : photo;
    if (!src) return;
    const base = photo.name.replace(/\.[^.]+$/, '') || 'ภาพขยาย';
    try {
      let doc: ReturnType<typeof buildUpscaledPrintDocument>;
      if (byFactor || !plan) {
        const W = Math.round((src.width / cfg.dpi) * 25.4 * 10) / 10;
        const H = Math.round((src.height / cfg.dpi) * 25.4 * 10) / 10;
        doc = buildUpscaledPrintDocument({ name: base, src: `asset:${src.id}`, naturalWidth: src.width, naturalHeight: src.height, paperWidthMm: W, paperHeightMm: H, dpi: cfg.dpi, fit: 'contain', preserveOriginal: cfg.preserve });
      } else {
        doc = buildUpscaledPrintDocument({
          name: `${base} ${PRINT_PHOTO_SIZES.find((p) => p.id === cfg.sizeId)?.label ?? `${cfg.wMm}×${cfg.hMm} มม.`}`,
          src: `asset:${src.id}`,
          naturalWidth: src.width,
          naturalHeight: src.height,
          paperWidthMm: plan.paperWidthMm,
          paperHeightMm: plan.paperHeightMm,
          dpi: cfg.dpi,
          fit: cfg.fit,
          preserveOriginal: cfg.preserve,
        });
      }
      openTab(doc);
      close();
    } catch (e) {
      reportError(e);
    }
  };

  const needRun = !!photo && scale > 1 && !current;
  const footerText =
    working ??
    (!photo
      ? 'เลือกรูปที่ต้องการขยาย'
      : scale <= 1
        ? 'ภาพละเอียดพอสำหรับขนาดนี้แล้ว — สร้างงานได้เลยโดยไม่ต้องขยาย'
        : current
          ? `ขยายแล้ว ${current.width}×${current.height} px — ลากเส้นกลางภาพเพื่อเทียบก่อน/หลัง`
          : 'กด "ขยายภาพ" แล้วตรวจผลก่อนสร้างงาน');

  return (
    <Modal
      title="ขยายภาพเพื่อพิมพ์"
      onClose={close}
      width={940}
      footer={
        <>
          <span className="muted small">{footerText}</span>
          <span className="spacer" />
          <button className="btn" onClick={close}>
            ยกเลิก
          </button>
          <button className="btn" disabled={!photo || scale <= 1 || !!working || !!current} onClick={() => void run()}>
            ขยายภาพ
          </button>
          <button className="btn primary" disabled={!photo || !!working || needRun} onClick={create}>
            สร้างงานพิมพ์
          </button>
        </>
      }
    >
      <div className="idphoto upscale">
        <div className="idphoto-crop">
          {photo ? (
            <>
              <canvas
                ref={canvas}
                style={{ width: VIEW, height: VIEW, cursor: current ? (zoom === '1:1' ? 'grab' : 'ew-resize') : 'default', touchAction: 'none' }}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                aria-label="ภาพเทียบก่อนและหลังขยาย"
              />
              <div className="row">
                <div className="seg">
                  <button className={zoom === 'fit' ? 'on' : ''} onClick={() => setZoom('fit')}>
                    ทั้งภาพ
                  </button>
                  <button className={zoom === '1:1' ? 'on' : ''} onClick={() => setZoom('1:1')}>
                    ขนาดจริง 100%
                  </button>
                </div>
                <button className="btn" onClick={() => void choose()}>
                  เปลี่ยนรูป
                </button>
              </div>
              {current && (
                <Field label="เส้นแบ่งก่อน/หลัง">
                  <input type="range" min={0} max={100} value={Math.round(split * 100)} onChange={(e) => setSplit(Number(e.target.value) / 100)} />
                </Field>
              )}
              <p className="muted small">{zoom === '1:1' ? 'ขนาดจริง: ลากเพื่อเลื่อนดูส่วนอื่น (ลากที่เส้นแบ่งเพื่อเทียบ)' : 'ทั้งภาพ: ลากซ้าย-ขวาเพื่อเลื่อนเส้นแบ่ง'} — ดูที่ใบหน้า/ดวงตาก่อนพิมพ์เสมอ</p>
            </>
          ) : (
            <div className="idphoto-empty">
              <button className="btn primary" onClick={() => void choose()}>
                เลือกรูป
              </button>
              <p className="muted small">รูปความละเอียดต่ำที่ต้องการพิมพ์ใหญ่ เช่น รูปจากมือถือ/ไลน์ รูปสแกนเก่า</p>
            </div>
          )}
        </div>

        <div className="idphoto-side">
          <Field label="ขนาดพิมพ์">
            <select value={cfg.sizeId} onChange={(e) => set({ sizeId: e.target.value })}>
              {PRINT_PHOTO_SIZES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">กำหนดเอง (มม.)</option>
              <option value="factor">ขยายตามอัตรา (×1.5 – ×4)</option>
            </select>
          </Field>
          {cfg.sizeId === 'custom' && (
            <div className="grid2">
              <Field label="กว้าง (มม.)">
                <NumberInput value={cfg.wMm} min={10} max={5000} onChange={(v) => set({ wMm: v })} />
              </Field>
              <Field label="สูง (มม.)">
                <NumberInput value={cfg.hMm} min={10} max={5000} onChange={(v) => set({ hMm: v })} />
              </Field>
            </div>
          )}
          {byFactor ? (
            <Field label="อัตราขยาย">
              <div className="seg">
                {[1.5, 2, 3, 4].map((f) => (
                  <button key={f} className={cfg.factor === f ? 'on' : ''} onClick={() => set({ factor: f })}>
                    ×{f}
                  </button>
                ))}
              </div>
            </Field>
          ) : (
            <Field label="การจัดภาพบนกระดาษ">
              <div className="seg">
                <button className={cfg.fit === 'cover' ? 'on' : ''} onClick={() => set({ fit: 'cover' })}>
                  เต็มกระดาษ (ครอปส่วนเกิน)
                </button>
                <button className={cfg.fit === 'contain' ? 'on' : ''} onClick={() => set({ fit: 'contain' })}>
                  เห็นภาพครบ
                </button>
              </div>
            </Field>
          )}
          <Field label="ความละเอียดงานพิมพ์">
            <div className="seg">
              {[150, 200, 300].map((d) => (
                <button key={d} className={cfg.dpi === d ? 'on' : ''} onClick={() => set({ dpi: d })}>
                  {d} DPI
                </button>
              ))}
            </div>
          </Field>

          {photo && out && (
            <div className="upscale-plan">
              <div>
                รูปเดิม {photo.width}×{photo.height} px{plan && <> · บนกระดาษได้ {Math.round(plan.dpiBefore)} DPI</>}
              </div>
              <div>
                {scale > 1 ? (
                  <>
                    ขยาย <b>×{scale}</b> → {out.width}×{out.height} px{plan && <> ≈ {Math.round(plan.dpiAfter)} DPI</>}
                  </>
                ) : (
                  'ไม่ต้องขยาย — ละเอียดพอแล้ว'
                )}
              </div>
              {plan && plan.scaleNeeded > 4 && <div className="warn-text">ภาพเล็กมากสำหรับขนาดนี้: ขยายสูงสุด ×4 ได้ประมาณ {Math.round(plan.dpiAfter)} DPI (ต้องการ {cfg.dpi}) — ดูใกล้จะไม่คม แนะนำพิมพ์เล็กลง</div>}
            </div>
          )}

          <Field label="วิธีขยาย">
            <div className="seg">
              <button className={method === 'ai' ? 'on' : ''} disabled={tooBigForAi} onClick={() => set({ method: 'ai' })}>
                AI (แนะนำ)
              </button>
              <button className={method === 'lanczos' ? 'on' : ''} onClick={() => set({ method: 'lanczos' })}>
                คำนวณ (Lanczos)
              </button>
            </div>
          </Field>
          {tooBigForAi && <p className="muted small">ภาพเกิน {AI_MAX_MP} ล้านพิกเซล ใช้การขยายแบบคำนวณ (ภาพขนาดนี้มักละเอียดพอแล้ว)</p>}
          {method === 'ai' && (
            <>
              <label className="check">
                <input
                  type="checkbox"
                  checked={cfg.preserve}
                  onChange={(e) => set({ preserve: e.target.checked, strength: Math.min(cfg.strength, maxUpscaleStrength(e.target.checked)) || defaultUpscaleStrength(e.target.checked) })}
                />
                ภาพบุคคล — รักษาใบหน้าเดิม (จำกัดความแรง AI ไม่เกิน {Math.round(maxUpscaleStrength(true) * 100)}%)
              </label>
              <Field label={`ความแรง AI: ${Math.round(strength * 100)}%`} hint="ต่ำ = ใกล้ภาพเดิม (นุ่ม) · สูง = คมขึ้น แต่ AI เติมรายละเอียดเอง (ผิวเนียน/ขอบตาชัดขึ้น)">
                <input type="range" min={0} max={Math.round(maxUpscaleStrength(cfg.preserve) * 100)} value={Math.round(strength * 100)} onChange={(e) => set({ strength: Number(e.target.value) / 100 })} />
              </Field>
              <p className="muted small">AI (Real-ESRGAN) รันในเครื่อง/เซิร์ฟเวอร์ของร้าน ไม่ส่งรูปออกภายนอก ไม่มีค่าใช้จ่าย · ครั้งแรกดาวน์โหลดโมเดล ~5 MB</p>
            </>
          )}
          {method === 'lanczos' && <p className="muted small">ขยายแบบคำนวณ ไม่สร้างรายละเอียดใหม่ ใบหน้าไม่เปลี่ยน แต่ภาพจะนุ่ม/เบลอเมื่อขยายมาก</p>}
        </div>
      </div>
    </Modal>
  );
}
