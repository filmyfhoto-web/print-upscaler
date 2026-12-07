import { useEffect, useRef, useState } from 'react';
import { buildTextReplacement, visibleImageRect, type ImageLayer, type Layer, type TextRegionInfo } from '@natta/shared';
import { Modal, Field } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { useEditor } from '../hooks';
import { assets } from '../lib/assets';
import { analyzeImageText, processAsset } from '../lib/imagetools';
import { fonts } from '../editor/fonts';

const VW = 600;
const VH = 420;
type Rect = { x: number; y: number; width: number; height: number };

interface Entry {
  key: number;
  rect: Rect;
  ink: Rect | null;
  text: string;
  confidence: number;
  textColor: string;
  backgroundColor: string;
  fontFamily: string;
  fontWeight: number;
  status: 'reading' | 'ready' | 'error';
  error?: string;
}

type Erase = 'erase' | 'cover' | 'keep';

/** วัดขนาดข้อความด้วยฟอนต์จริง (หน่วย em) — ใช้คำนวณขนาดตัวอักษรให้ทับข้อความเดิมพอดี */
async function measureEm(text: string, family: string, weight: number, lineHeight: number): Promise<{ widthEm: number; heightEm: number }> {
  await fonts.ensure(family, weight).catch(() => false);
  const g = document.createElement('canvas').getContext('2d')!;
  g.font = `${weight} 100px "${family}"`;
  const lines = text.split('\n');
  let w = 0;
  let asc = 0;
  let desc = 0;
  for (const l of lines) {
    const m = g.measureText(l || ' ');
    w = Math.max(w, m.width);
    asc = Math.max(asc, m.actualBoundingBoxAscent);
    desc = Math.max(desc, m.actualBoundingBoxDescent);
  }
  return { widthEm: w / 100, heightEm: ((lines.length - 1) * lineHeight * 100 + asc + desc) / 100 };
}

/** แทนข้อความในภาพด้วยตัวอักษรจริง: เลือกกรอบ → OCR อ่านให้ → ผู้ใช้ตรวจ/แก้ → ลบข้อความเดิม + วางเลเยอร์ข้อความ */
export function TextReplaceDialog() {
  const close = useApp((s) => s.closeDialog);
  const layerId = useApp((s) => s.dialogProps.layerId as string | undefined);
  const { ed } = useEditor();
  const layer = ed?.getDocument().layers.find((l): l is ImageLayer => l.id === layerId && l.type === 'image') ?? null;
  const assetId = layer?.src.startsWith('asset:') ? layer.src.slice(6) : null;
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [erase, setErase] = useState<Erase>('erase');
  const [preview, setPreview] = useState(true);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [font, setFont] = useState({ family: 'Sarabun', weight: 700 });
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const seq = useRef(1);
  const drag = useRef<{ x: number; y: number; cur: { x: number; y: number } } | null>(null);
  const [, redraw] = useState(0);

  useEffect(() => {
    if (!assetId) return;
    let alive = true;
    void assets.load(assetId).then((a) => {
      const im = new Image();
      im.onload = () => alive && setImg(im);
      im.src = a.url;
    });
    return () => {
      alive = false;
    };
  }, [assetId]);

  const vis = layer ? visibleImageRect(layer) : { x: 0, y: 0, width: 1, height: 1 };
  const k = Math.min(VW / vis.width, VH / vis.height);
  const ox = (VW - vis.width * k) / 2;
  const oy = (VH - vis.height * k) / 2;
  const toView = (r: Rect): Rect => ({ x: ox + (r.x - vis.x) * k, y: oy + (r.y - vis.y) * k, width: r.width * k, height: r.height * k });
  const toPx = (x: number, y: number) => ({ x: vis.x + (x - ox) / k, y: vis.y + (y - oy) / k });

  const update = (key: number, p: Partial<Entry>) => setEntries((es) => es.map((e) => (e.key === key ? { ...e, ...p } : e)));
  const fromRegion = (r: TextRegionInfo, key: number): Entry => ({
    key,
    rect: r.rect,
    ink: r.ink,
    text: r.text,
    confidence: r.confidence,
    textColor: r.textColor,
    backgroundColor: r.backgroundColor,
    fontFamily: font.family,
    fontWeight: font.weight,
    status: 'ready',
  });

  const addBox = async (rect: Rect) => {
    if (!assetId) return;
    const key = seq.current++;
    setEntries((es) => [...es, { key, rect, ink: null, text: '', confidence: 0, textColor: '#000000', backgroundColor: '#FFFFFF', fontFamily: font.family, fontWeight: font.weight, status: 'reading' }]);
    setSel(key);
    setChecked(false);
    try {
      const [r] = await analyzeImageText(assetId, rect);
      if (r) setEntries((es) => es.map((e) => (e.key === key ? { ...fromRegion(r, key), fontFamily: e.fontFamily, fontWeight: e.fontWeight } : e)));
    } catch (e) {
      update(key, { status: 'error', error: (e as Error).message });
    }
  };

  const detectAll = async () => {
    if (!assetId) return;
    setBusy('กำลังค้นหาข้อความทั้งภาพ… (ครั้งแรกดาวน์โหลดข้อมูลภาษา ~5 MB)');
    try {
      const rs = await analyzeImageText(assetId);
      const inside = rs.filter((r) => r.rect.x + r.rect.width > vis.x && r.rect.x < vis.x + vis.width && r.rect.y + r.rect.height > vis.y && r.rect.y < vis.y + vis.height);
      if (!inside.length) reportError(new Error('ไม่พบข้อความที่อ่านได้ — ลากกรอบรอบข้อความเองได้'));
      setEntries((es) => [...es, ...inside.map((r) => fromRegion(r, seq.current++))]);
      setChecked(false);
    } catch (e) {
      reportError(e, 'ค้นหาข้อความไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  // ----- วาดภาพ + กรอบ + ตัวอย่างผลลัพธ์ -----
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !img || !layer) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = VW * dpr;
    cv.height = VH * dpr;
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#E8ECF0';
    g.fillRect(0, 0, VW, VH);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, vis.x, vis.y, vis.width, vis.height, ox, oy, vis.width * k, vis.height * k);
    for (const e of entries) {
      const v = toView(e.ink ?? e.rect);
      if (preview && e.status === 'ready' && e.text.trim()) {
        const pad = Math.max(1, v.height * 0.12);
        if (erase !== 'keep') {
          g.fillStyle = e.backgroundColor;
          g.fillRect(v.x - pad, v.y - pad, v.width + 2 * pad, v.height + 2 * pad);
        }
        const lines = e.text.split('\n');
        g.font = `${e.fontWeight} 100px "${e.fontFamily}"`;
        const mw = Math.max(...lines.map((l) => g.measureText(l).width));
        const m = g.measureText(lines[0]!);
        const hEm = ((lines.length - 1) * 120 + m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / 100;
        const size = Math.min(v.width / (mw / 100), v.height / hEm);
        g.font = `${e.fontWeight} ${size}px "${e.fontFamily}"`;
        g.fillStyle = e.textColor;
        g.textAlign = 'center';
        g.textBaseline = 'alphabetic';
        const total = (lines.length - 1) * size * 1.2;
        const asc = (m.actualBoundingBoxAscent / 100) * size;
        const desc = (m.actualBoundingBoxDescent / 100) * size;
        const top = v.y + v.height / 2 - (total + asc + desc) / 2;
        lines.forEach((l, i) => g.fillText(l, v.x + v.width / 2, top + asc + i * size * 1.2));
      }
      const r = toView(e.rect);
      g.strokeStyle = e.key === sel ? '#3F82C4' : 'rgba(63,130,196,0.6)';
      g.lineWidth = e.key === sel ? 2 : 1;
      g.setLineDash(e.status === 'reading' ? [4, 3] : []);
      g.strokeRect(r.x, r.y, r.width, r.height);
      g.setLineDash([]);
      g.fillStyle = e.key === sel ? '#3F82C4' : 'rgba(63,130,196,0.8)';
      g.fillRect(r.x, r.y - 14, 18, 14);
      g.fillStyle = '#FFFFFF';
      g.font = '600 10px sans-serif';
      g.textAlign = 'center';
      g.fillText(String(entries.indexOf(e) + 1), r.x + 9, r.y - 3);
    }
    const d = drag.current;
    if (d) {
      g.strokeStyle = '#102A43';
      g.setLineDash([5, 3]);
      g.strokeRect(Math.min(d.x, d.cur.x), Math.min(d.y, d.cur.y), Math.abs(d.cur.x - d.x), Math.abs(d.cur.y - d.y));
      g.setLineDash([]);
    }
  });

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pos(e);
    const hit = [...entries].reverse().find((en) => {
      const v = toView(en.rect);
      return p.x >= v.x && p.x <= v.x + v.width && p.y >= v.y && p.y <= v.y + v.height;
    });
    if (hit) {
      setSel(hit.key);
      return;
    }
    drag.current = { ...p, cur: p };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current) return;
    drag.current.cur = pos(e);
    redraw((n) => n + 1);
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    redraw((n) => n + 1);
    if (!d || Math.abs(d.cur.x - d.x) < 6 || Math.abs(d.cur.y - d.y) < 4) return;
    const a = toPx(Math.min(d.x, d.cur.x), Math.min(d.y, d.cur.y));
    const b = toPx(Math.max(d.x, d.cur.x), Math.max(d.y, d.cur.y));
    const x0 = Math.max(vis.x, a.x);
    const y0 = Math.max(vis.y, a.y);
    const x1 = Math.min(vis.x + vis.width, b.x);
    const y1 = Math.min(vis.y + vis.height, b.y);
    if (x1 - x0 < 2 || y1 - y0 < 2) return;
    void addBox({ x: Math.round(x0), y: Math.round(y0), width: Math.round(x1 - x0), height: Math.round(y1 - y0) });
  };

  const ready = entries.filter((e) => e.status === 'ready' && e.text.trim());
  const pending = entries.some((e) => e.status === 'reading');

  const apply = async () => {
    if (!ed || !layer || !assetId || !ready.length) return;
    setBusy('กำลังวางข้อความ…');
    try {
      if (erase === 'erase') {
        const a = await processAsset(assetId, [{ op: 'eraseRegions', rects: ready.map((e) => e.ink ?? e.rect) }], `${layer.name || 'ภาพ'}-ลบข้อความเดิม.png`);
        await ed.replaceImageSource(layer.id, a, true);
      }
      const cur = ed.getDocument().layers.find((l): l is ImageLayer => l.id === layer.id && l.type === 'image') ?? layer;
      const out: Layer[] = [];
      for (const e of ready) {
        const measure = await measureEm(e.text.trim(), e.fontFamily, e.fontWeight, 1.2);
        out.push(
          ...buildTextReplacement({
            image: cur,
            ink: e.ink ?? e.rect,
            text: e.text.trim(),
            textColor: e.textColor,
            backgroundColor: e.backgroundColor,
            fontFamily: e.fontFamily,
            fontWeight: e.fontWeight,
            measure,
            cover: erase === 'cover',
          }),
        );
      }
      await ed.addLayers(out);
      close();
    } catch (e) {
      reportError(e, 'แทนข้อความไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  if (!layer || !assetId) {
    return (
      <Modal title="แทนข้อความในภาพด้วยตัวอักษรจริง" onClose={close}>
        <p>เลือกรูปภาพบนงานก่อน แล้วกดปุ่มนี้ใหม่</p>
      </Modal>
    );
  }
  const rotated = layer.rotation % 360 !== 0;
  const families = fonts.families();
  const cur = entries.find((e) => e.key === sel) ?? null;

  return (
    <Modal
      title="แทนข้อความในภาพด้วยตัวอักษรจริง"
      onClose={close}
      width={1040}
      footer={
        <>
          <span className="muted small">{busy ?? (pending ? 'กำลังอ่านข้อความ…' : `${ready.length} ข้อความพร้อมวาง`)}</span>
          <span className="spacer" />
          <button className="btn" onClick={close}>
            ยกเลิก
          </button>
          <button className="btn primary" disabled={!ready.length || pending || !checked || !!busy || rotated} onClick={() => void apply()}>
            วางข้อความจริง
          </button>
        </>
      }
    >
      <div className="textreplace">
        <div>
          <canvas
            ref={canvas}
            style={{ width: VW, height: VH, cursor: 'crosshair', touchAction: 'none', borderRadius: 6 }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            aria-label="ภาพสำหรับเลือกกรอบข้อความ"
          />
          <div className="row">
            <button className="btn" disabled={!!busy} onClick={() => void detectAll()}>
              ค้นหาข้อความทั้งภาพ (อัตโนมัติ)
            </button>
            <label className="check">
              <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} /> แสดงตัวอย่างผลลัพธ์
            </label>
          </div>
          <p className="muted small">ลากกรอบรอบข้อความที่ต้องการแทน (หนึ่งกรอบต่อหนึ่งบรรทัดหรือหนึ่งก้อนข้อความ) — ระบบอ่านข้อความและหาสีให้ แล้วตรวจ/แก้ให้ถูกทุกตัวก่อนวาง</p>
          {rotated && <p className="warn-text small">ภาพนี้หมุนอยู่ — หมุนกลับเป็น 0° ก่อน แล้วค่อยแทนข้อความ</p>}
        </div>
        <div className="textreplace-side">
          <div className="grid2">
            <Field label="ฟอนต์ (ทุกข้อความใหม่)">
              <select
                value={font.family}
                onChange={(e) => {
                  setFont({ ...font, family: e.target.value });
                  setEntries((es) => es.map((x) => ({ ...x, fontFamily: e.target.value })));
                }}
              >
                {families.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="ความหนา">
              <select
                value={font.weight}
                onChange={(e) => {
                  const w = Number(e.target.value);
                  setFont({ ...font, weight: w });
                  setEntries((es) => es.map((x) => ({ ...x, fontWeight: w })));
                }}
              >
                <option value={400}>ปกติ</option>
                <option value={600}>หนา</option>
                <option value={700}>หนามาก</option>
              </select>
            </Field>
          </div>
          <div className="textreplace-list">
            {entries.length === 0 && <p className="muted small">ยังไม่มีข้อความ — ลากกรอบบนภาพ หรือกด "ค้นหาข้อความทั้งภาพ"</p>}
            {entries.map((e, i) => (
              <div key={e.key} className={`textreplace-item${e.key === sel ? ' on' : ''}`} onClick={() => setSel(e.key)}>
                <div className="row">
                  <b>{i + 1}</b>
                  {e.status === 'reading' && <span className="muted small">กำลังอ่าน…</span>}
                  {e.status === 'error' && <span className="warn-text small">{e.error}</span>}
                  {e.status === 'ready' && (e.confidence >= 92 ? <span className="muted small">อ่านได้ {e.confidence}% — ตรวจอีกครั้ง</span> : <span className="warn-text small">อ่านไม่มั่นใจ ({e.confidence}%) — ตรวจทุกตัว</span>)}
                  <span className="spacer" />
                  <input type="color" title="สีตัวอักษร" value={e.textColor} onChange={(ev) => update(e.key, { textColor: ev.target.value.toUpperCase() })} />
                  <input type="color" title="สีพื้น (ใช้ลบ/ทับข้อความเดิม)" value={e.backgroundColor} onChange={(ev) => update(e.key, { backgroundColor: ev.target.value.toUpperCase() })} />
                  <button
                    className="btn small"
                    title="ลบกรอบนี้"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setEntries((es) => es.filter((x) => x.key !== e.key));
                    }}
                  >
                    ✕
                  </button>
                </div>
                <textarea
                  rows={Math.max(1, e.text.split('\n').length)}
                  value={e.text}
                  disabled={e.status === 'reading'}
                  placeholder={e.status === 'ready' ? 'พิมพ์ข้อความที่ถูกต้อง' : ''}
                  onChange={(ev) => {
                    update(e.key, { text: ev.target.value, status: e.status === 'error' ? 'ready' : e.status });
                    setChecked(false);
                  }}
                />
              </div>
            ))}
          </div>
          {cur && cur.status === 'ready' && !cur.ink && <p className="warn-text small">ไม่พบตัวอักษรในกรอบ {entries.indexOf(cur) + 1} — จะวางข้อความเต็มกรอบที่ลาก</p>}
          <Field label="ข้อความเดิมในภาพ">
            <div className="seg">
              <button className={erase === 'erase' ? 'on' : ''} onClick={() => setErase('erase')}>
                ลบ (ระบายจากพื้นรอบ ๆ)
              </button>
              <button className={erase === 'cover' ? 'on' : ''} onClick={() => setErase('cover')}>
                ทับด้วยกล่องสีพื้น
              </button>
              <button className={erase === 'keep' ? 'on' : ''} onClick={() => setErase('keep')}>
                ไม่ลบ
              </button>
            </div>
          </Field>
          <p className="muted small">
            {erase === 'erase'
              ? 'เหมาะกับพื้นสีเรียบ/ไล่สี (แก้ไขย้อนกลับได้ด้วย Ctrl+Z) — พื้นที่เป็นภาพถ่ายลายละเอียดใช้ "ทับด้วยกล่องสีพื้น" จะเรียบร้อยกว่า'
              : erase === 'cover'
                ? 'วางกล่องสีพื้นเป็นเลเยอร์แยกใต้ข้อความใหม่ ภาพเดิมไม่ถูกแก้'
                : 'วางข้อความใหม่ทับเฉย ๆ (ใช้ตอนข้อความเดิมถูกลบไว้แล้ว)'}
          </p>
          <label className="check">
            <input type="checkbox" checked={checked} disabled={!ready.length} onChange={(e) => setChecked(e.target.checked)} />
            ตรวจข้อความทุกบรรทัดแล้ว ถูกต้องทุกตัวอักษร (ชื่อ เบอร์โทร ราคา)
          </label>
          <p className="muted small">อ่านข้อความด้วย Tesseract ในเครื่อง/เซิร์ฟเวอร์ของร้าน ไม่ส่งภาพออกภายนอก ไม่มีค่าใช้จ่าย — ผลอ่านเป็นเพียงข้อความตั้งต้น อาจผิดได้ โดยเฉพาะตัวเล็กหรือฟอนต์ตกแต่ง</p>
        </div>
      </div>
    </Modal>
  );
}
