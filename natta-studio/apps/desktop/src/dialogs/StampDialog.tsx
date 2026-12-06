import { useEffect, useMemo, useRef, useState } from 'react';
import { STAMP_INKS, STAMP_PRESETS, buildStamp, mirrorStampForBlock, type DesignDocument, type StampBorder, type StampShape } from '@natta/shared';
import { Modal, Field, NumberInput } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { fonts } from '../editor/fonts';
import { renderPreview } from '../editor/export';

const LS_KEY = 'natta.stamp';
interface Saved {
  presetId: string;
  shape: StampShape;
  widthMm: number;
  heightMm: number;
  border: StampBorder;
  topText: string;
  bottomText: string;
  center: string;
  stars: boolean;
  fontFamily: string;
  fontWeight: number;
  color: string;
}
const DEFAULTS: Saved = {
  presetId: 'round-42',
  shape: 'round',
  widthMm: 42,
  heightMm: 42,
  border: 'double',
  topText: 'ห้างหุ้นส่วนจำกัด ตัวอย่างการพิมพ์',
  bottomText: 'จังหวัดกรุงเทพมหานคร',
  center: 'ตัวอย่าง',
  stars: true,
  fontFamily: 'Sarabun',
  fontWeight: 700,
  color: STAMP_INKS[0]!.color,
};
function loadSaved(): Saved {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(LS_KEY) ?? '{}') as Partial<Saved>) };
  } catch {
    return DEFAULTS;
  }
}

/** วัดความกว้างข้อความด้วยฟอนต์จริง (หน่วย มม. ที่ขนาดตัวอักษร fontMm) */
function makeMeasure(family: string, weight: number) {
  const ctx = document.createElement('canvas').getContext('2d')!;
  ctx.font = `${weight} 100px "${family}", sans-serif`;
  const cache = new Map<string, number>();
  return (text: string, fontMm: number) => {
    let w = cache.get(text);
    if (w === undefined) {
      w = ctx.measureText(text).width / 100;
      cache.set(text, w);
    }
    return w * fontMm;
  };
}

/** Design Studio → ตรายาง: สร้างตรายางกลม/วงรี/สี่เหลี่ยม เป็นเลเยอร์แก้ไขได้ + ไฟล์ทำบล็อก (กลับด้าน ขาว-ดำ) */
export function StampDialog() {
  const close = useApp((s) => s.closeDialog);
  const openTab = useApp((s) => s.openTab);
  const [cfg, setCfg] = useState<Saved>(loadSaved);
  const set = (p: Partial<Saved>) => setCfg((c) => ({ ...c, ...p }));
  useEffect(() => localStorage.setItem(LS_KEY, JSON.stringify(cfg)), [cfg]);

  const families = useMemo(() => fonts.families(), []);
  const weights = useMemo(() => fonts.weights(cfg.fontFamily), [cfg.fontFamily]);
  const [fontReady, setFontReady] = useState(0);
  const [mirror, setMirror] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    let alive = true;
    void fonts.ensure(cfg.fontFamily, cfg.fontWeight).then(async () => {
      // รอให้เบราว์เซอร์ใช้ฟอนต์ได้จริงก่อนวัดความกว้าง
      await document.fonts.load(`${cfg.fontWeight} 20px "${cfg.fontFamily}"`, 'กขabc').catch(() => undefined);
      if (alive) setFontReady((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, [cfg.fontFamily, cfg.fontWeight]);

  const isRound = cfg.shape === 'round';
  const isRect = cfg.shape === 'rect';

  const { doc, error } = useMemo((): { doc: DesignDocument | null; error: string | null } => {
    if (!fontReady) return { doc: null, error: null };
    try {
      const d = buildStamp({
        name: `ตรายาง ${cfg.center.split('\n')[0]?.trim() || cfg.topText.trim() || ''}`.trim(),
        shape: cfg.shape,
        widthMm: cfg.widthMm,
        heightMm: isRound ? cfg.widthMm : cfg.heightMm,
        border: cfg.border,
        topText: cfg.topText,
        bottomText: cfg.bottomText,
        centerLines: cfg.center.split('\n'),
        stars: cfg.stars,
        fontFamily: cfg.fontFamily,
        fontWeight: cfg.fontWeight,
        color: cfg.color,
        measure: makeMeasure(cfg.fontFamily, cfg.fontWeight),
      });
      return { doc: d, error: null };
    } catch (e) {
      return { doc: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [cfg, fontReady, isRound]);

  useEffect(() => {
    if (!doc) return;
    const my = ++seq.current;
    const t = setTimeout(() => {
      void renderPreview(mirror ? mirrorStampForBlock(doc) : doc, 420)
        .then((url) => {
          if (my !== seq.current) return URL.revokeObjectURL(url);
          setPreview((old) => {
            if (old) URL.revokeObjectURL(old);
            return url;
          });
        })
        .catch((e) => reportError(e, 'แสดงตัวอย่างไม่สำเร็จ'));
    }, 150);
    return () => clearTimeout(t);
  }, [doc, mirror]);
  useEffect(() => () => setPreview((old) => (old && URL.revokeObjectURL(old), null)), []);

  const pickPreset = (id: string) => {
    const p = STAMP_PRESETS.find((x) => x.id === id);
    if (p) set({ presetId: id, shape: p.shape, widthMm: p.widthMm, heightMm: p.heightMm });
    else set({ presetId: 'custom' });
  };

  const create = (block: boolean) => {
    if (!doc) return;
    openTab(block ? mirrorStampForBlock(doc) : doc, { meta: { note: block ? 'ไฟล์ทำบล็อกตรายาง (กลับด้าน ขาว-ดำ)' : 'ตรายาง' } });
    useApp.getState().toast('success', block ? 'สร้างไฟล์ทำบล็อกแล้ว — ส่งออกเป็น SVG (เวกเตอร์) หรือ PNG 1200 DPI' : 'สร้างงานตรายางแล้ว — แก้ข้อความ/ย้ายตำแหน่งได้ทุกตัว');
    close();
  };

  return (
    <Modal
      title="สร้างตรายาง"
      onClose={close}
      width={900}
      footer={
        <>
          <span className="muted small" style={{ marginRight: 'auto' }}>ข้อความเป็นเลเยอร์ข้อความจริง เส้นขอบเป็นรูปทรง · ส่งออก SVG ได้เวกเตอร์ · ภาพ PNG สูงสุด 1200 DPI</span>
          <button className="btn" onClick={close}>
            ยกเลิก
          </button>
          <button className="btn" disabled={!doc} onClick={() => create(true)} title="กลับด้านซ้าย-ขวา ทุกอย่างเป็นสีดำบนพื้นขาว สำหรับส่งร้านทำบล็อก">
            สร้างไฟล์ทำบล็อก (กลับด้าน ขาว-ดำ)
          </button>
          <button className="btn primary" disabled={!doc} onClick={() => create(false)}>
            สร้างงานตรายาง
          </button>
        </>
      }
    >
      <div className="stamp-grid">
        <div className="stamp-form">
          <Field label="รูปแบบ / ขนาด">
            <select value={cfg.presetId} onChange={(e) => pickPreset(e.target.value)}>
              {STAMP_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">กำหนดเอง…</option>
            </select>
          </Field>
          {cfg.presetId === 'custom' && (
            <div className="row">
              <Field label="รูปทรง">
                <select value={cfg.shape} onChange={(e) => set({ shape: e.target.value as StampShape })}>
                  <option value="round">กลม</option>
                  <option value="oval">วงรี</option>
                  <option value="rect">สี่เหลี่ยม</option>
                </select>
              </Field>
              <Field label={isRound ? 'เส้นผ่านศูนย์กลาง (มม.)' : 'กว้าง (มม.)'}>
                <NumberInput value={cfg.widthMm} min={10} max={150} step={1} onChange={(v) => set({ widthMm: v })} />
              </Field>
              {!isRound && (
                <Field label="สูง (มม.)">
                  <NumberInput value={cfg.heightMm} min={8} max={150} step={1} onChange={(v) => set({ heightMm: v })} />
                </Field>
              )}
            </div>
          )}
          <Field label="เส้นขอบ">
            <select value={cfg.border} onChange={(e) => set({ border: e.target.value as StampBorder })}>
              <option value="single">เส้นเดียว</option>
              <option value="double">เส้นคู่</option>
            </select>
          </Field>
          <Field label={isRect ? 'บรรทัดบน' : 'ข้อความโค้งด้านบน'}>
            <input value={cfg.topText} maxLength={80} onChange={(e) => set({ topText: e.target.value })} />
          </Field>
          <Field label={isRect ? 'บรรทัดกลาง (หลายบรรทัดได้)' : 'ข้อความตรงกลาง (หลายบรรทัดได้)'}>
            <textarea rows={2} value={cfg.center} maxLength={200} onChange={(e) => set({ center: e.target.value })} />
          </Field>
          <Field label={isRect ? 'บรรทัดล่าง' : 'ข้อความโค้งด้านล่าง'}>
            <input value={cfg.bottomText} maxLength={80} onChange={(e) => set({ bottomText: e.target.value })} />
          </Field>
          {!isRect && (
            <label className="check">
              <input type="checkbox" checked={cfg.stars} onChange={(e) => set({ stars: e.target.checked })} /> ดาวคั่นข้อความบน-ล่าง
            </label>
          )}
          <div className="row">
            <Field label="ฟอนต์">
              <select value={cfg.fontFamily} onChange={(e) => set({ fontFamily: e.target.value })}>
                {families.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="น้ำหนัก">
              <select value={cfg.fontWeight} onChange={(e) => set({ fontWeight: Number(e.target.value) })}>
                {(weights.length ? weights : [400, 700]).map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="สีหมึก">
            <div className="stamp-inks">
              {STAMP_INKS.map((ink) => (
                <button
                  key={ink.id}
                  className={`stamp-ink${cfg.color === ink.color ? ' active' : ''}`}
                  style={{ background: ink.color }}
                  title={ink.label}
                  aria-label={`หมึก${ink.label}`}
                  onClick={() => set({ color: ink.color })}
                />
              ))}
              <input type="color" value={cfg.color} onChange={(e) => set({ color: e.target.value.toUpperCase() })} title="เลือกสีเอง" />
            </div>
          </Field>
        </div>
        <div className="stamp-preview">
          <div className="seg">
            <button className={!mirror ? 'on' : ''} onClick={() => setMirror(false)}>
              งานจริง
            </button>
            <button className={mirror ? 'on' : ''} onClick={() => setMirror(true)}>
              ไฟล์ทำบล็อก (กลับด้าน)
            </button>
          </div>
          <div className="stamp-canvas">{error ? <div className="muted small" style={{ color: '#B42318', padding: 16 }}>{error}</div> : preview ? <img src={preview} alt="ตัวอย่างตรายาง" /> : <div className="muted small">กำลังเตรียมฟอนต์…</div>}</div>
          <div className="muted small" style={{ textAlign: 'center' }}>
            {doc ? `${doc.size.widthMm}×${doc.size.heightMm} มม. (รวมขอบ 1 มม.) · ${doc.layers.length} เลเยอร์ · ${doc.size.dpi} DPI` : ''}
            <br />
            ข้อความยาวเกินโค้งจะย่อขนาดอัตโนมัติ — ตรวจตัวสะกดก่อนส่งทำบล็อกทุกครั้ง
          </div>
        </div>
      </div>
    </Modal>
  );
}
