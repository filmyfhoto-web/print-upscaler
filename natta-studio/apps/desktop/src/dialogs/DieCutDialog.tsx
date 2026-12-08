import { useEffect, useMemo, useRef, useState } from 'react';
import { contoursBounds, contoursToPath, dieCutContours, newId, type ImageLayer, type Pt, type ShapeLayer } from '@natta/shared';
import { Modal, Field, NumberInput } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { useEditor } from '../hooks';
import { layerToObject } from '../editor/convert';
import { renderTiles } from '../editor/export';
import { assets } from '../lib/assets';
import { bridge, downloadBlob } from '../lib/platform';

const LS_KEY = 'natta.diecut';
const WORK_PX = 1000; // ความละเอียดกริดที่ใช้คำนวณ (ด้านยาว)
const VIEW = 420;
type Mode = 'contour' | 'rect' | 'ellipse';
interface Saved {
  mode: Mode;
  offsetMm: number;
  bridgeMm: number;
  smooth: number;
  cornerMm: number;
  backing: boolean;
  color: string;
  strokeMm: number;
}
const DEFAULTS: Saved = { mode: 'contour', offsetMm: 2, bridgeMm: 0, smooth: 3, cornerMm: 3, backing: true, color: '#FF00FF', strokeMm: 0.25 };
function loadSaved(): Saved {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(LS_KEY) ?? '{}') as Partial<Saved>) };
  } catch {
    return DEFAULTS;
  }
}

interface Render {
  url: string;
  alpha: Uint8ClampedArray;
  w: number;
  h: number;
  /** พิกเซลต่อ มม. */
  k: number;
  /** สัดส่วนพื้นที่โปร่งใส */
  transparent: number;
}

/** เรนเดอร์เลเยอร์ภาพเดี่ยว (ครอป/กลับด้าน/ทรงภาพ ตามจริง ไม่หมุน) แล้วอ่านช่องโปร่งใส */
async function renderLayerAlpha(layer: ImageLayer): Promise<Render> {
  const k = WORK_PX / Math.max(layer.width, layer.height);
  const local: ImageLayer = { ...layer, x: 0, y: 0, rotation: 0, opacity: 1, visible: true, shadow: null };
  const obj = await layerToObject(local, assets.resolve);
  obj.objectCaching = false;
  const r = await renderTiles([obj], { x: 0, y: 0, width: layer.width, height: layer.height }, k * 25.4);
  const blob = r.tiles[0]!.blob;
  const bmp = await createImageBitmap(blob);
  const cv = document.createElement('canvas');
  cv.width = bmp.width;
  cv.height = bmp.height;
  const ctx = cv.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0);
  const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
  const alpha = new Uint8ClampedArray(cv.width * cv.height);
  let clear = 0;
  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = data[i * 4 + 3]!;
    if (alpha[i]! < 128) clear++;
  }
  return { url: URL.createObjectURL(blob), alpha, w: cv.width, h: cv.height, k: cv.width / layer.width, transparent: clear / alpha.length };
}

/** เส้นรอบรูปทรงพื้นฐาน (มม. ในกรอบภาพ) */
function basicShape(mode: 'rect' | 'ellipse', w: number, h: number, off: number, corner: number): Pt[][] {
  const x0 = -off;
  const y0 = -off;
  const W = w + 2 * off;
  const H = h + 2 * off;
  const pts: Pt[] = [];
  if (mode === 'ellipse') {
    for (let i = 0; i < 180; i++) {
      const t = (i / 180) * 2 * Math.PI;
      pts.push({ x: x0 + W / 2 + (W / 2) * Math.cos(t), y: y0 + H / 2 + (H / 2) * Math.sin(t) });
    }
    return [pts];
  }
  const r = Math.max(0, Math.min(corner + off, W / 2, H / 2));
  const arc = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i <= 12; i++) {
      const t = a0 + (i / 12) * (Math.PI / 2);
      pts.push({ x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) });
    }
  };
  if (r < 0.01) return [[{ x: x0, y: y0 }, { x: x0 + W, y: y0 }, { x: x0 + W, y: y0 + H }, { x: x0, y: y0 + H }]];
  arc(x0 + W - r, y0 + r, -Math.PI / 2);
  arc(x0 + W - r, y0 + H - r, 0);
  arc(x0 + r, y0 + H - r, Math.PI / 2);
  arc(x0 + r, y0 + r, Math.PI);
  return [pts];
}

/** จุดในกรอบภาพ (มม.) → พิกัดงาน (มม.) ตามมุมหมุนของภาพ */
function toWorld(layer: ImageLayer) {
  const a = (layer.rotation * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const cx = layer.x + layer.width / 2;
  const cy = layer.y + layer.height / 2;
  return (q: Pt): Pt => {
    const dx = q.x - layer.width / 2;
    const dy = q.y - layer.height / 2;
    return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
  };
}

/** Print Studio → สติกเกอร์ไดคัท: สร้างเส้นตัดรอบภาพ (ขยายจากขอบโปร่งใส) เป็นเลเยอร์เส้นจริง + ขอบขาว */
export function DieCutDialog() {
  const close = useApp((s) => s.closeDialog);
  const layerId = useApp((s) => s.dialogProps.layerId as string | undefined);
  const { ed } = useEditor();
  const layer = useMemo(() => (layerId ? (ed?.getDocument().layers.find((l): l is ImageLayer => l.id === layerId && l.type === 'image') ?? null) : null), [ed, layerId]);
  const [cfg, setCfg] = useState<Saved>(loadSaved);
  const set = (p: Partial<Saved>) => setCfg((c) => ({ ...c, ...p }));
  useEffect(() => localStorage.setItem(LS_KEY, JSON.stringify(cfg)), [cfg]);
  const [render, setRender] = useState<Render | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!layer) return;
    let alive = true;
    let url: string | null = null;
    void renderLayerAlpha(layer)
      .then((r) => {
        url = r.url;
        if (!alive) return URL.revokeObjectURL(r.url);
        setRender(r);
        // ภาพไม่มีพื้นโปร่งใส → เส้นตามรูปทรงเป็นแค่สี่เหลี่ยม ใช้แบบมุมมนแทน
        if (r.transparent < 0.01) setCfg((c) => (c.mode === 'contour' ? { ...c, mode: 'rect' } : c));
      })
      .catch((e) => {
        setFailed(e instanceof Error ? e.message : String(e));
        reportError(e, 'อ่านภาพไม่สำเร็จ');
      });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [layer]);

  // เส้นไดคัทในกรอบภาพ (มม.)
  const loops = useMemo((): Pt[][] | null => {
    if (!render || !layer) return null;
    if (cfg.mode !== 'contour') return basicShape(cfg.mode, layer.width, layer.height, cfg.offsetMm, cfg.cornerMm);
    const raw = dieCutContours(render.alpha, render.w, render.h, {
      offsetPx: cfg.offsetMm * render.k,
      bridgePx: cfg.bridgeMm * render.k,
      smooth: cfg.smooth,
      tolerancePx: 0.4,
    });
    return raw.map((l) => l.map((q) => ({ x: q.x / render.k, y: q.y / render.k })));
  }, [render, layer, cfg.mode, cfg.offsetMm, cfg.bridgeMm, cfg.smooth, cfg.cornerMm]);

  // ตัวอย่าง
  useEffect(() => {
    const el = canvas.current;
    if (!el || !render || !layer || !loops) return;
    const b = contoursBounds(loops) ?? { x: 0, y: 0, width: layer.width, height: layer.height };
    const x0 = Math.min(0, b.x) - 2;
    const y0 = Math.min(0, b.y) - 2;
    const x1 = Math.max(layer.width, b.x + b.width) + 2;
    const y1 = Math.max(layer.height, b.y + b.height) + 2;
    const s = VIEW / Math.max(x1 - x0, y1 - y0);
    el.width = Math.round((x1 - x0) * s);
    el.height = Math.round((y1 - y0) * s);
    const ctx = el.getContext('2d')!;
    ctx.fillStyle = '#C9D3DD';
    ctx.fillRect(0, 0, el.width, el.height);
    const path = new Path2D();
    for (const l of loops) l.forEach((q, i) => (i ? path.lineTo((q.x - x0) * s, (q.y - y0) * s) : path.moveTo((q.x - x0) * s, (q.y - y0) * s)));
    path.closePath();
    if (cfg.backing) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fill(path);
    }
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, -x0 * s, -y0 * s, layer.width * s, layer.height * s);
      ctx.strokeStyle = cfg.color;
      ctx.lineWidth = Math.max(1.2, cfg.strokeMm * s);
      ctx.stroke(path);
    };
    img.src = render.url;
  }, [render, layer, loops, cfg.backing, cfg.color, cfg.strokeMm]);

  const worldLoops = () => (layer && loops ? loops.map((l) => l.map(toWorld(layer))) : []);

  const apply = async () => {
    if (!ed || !layer || !loops?.length) return;
    const b = contoursBounds(loops)!;
    const lc = toWorld(layer)({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
    const d = contoursToPath(loops, 1, 0, 0, 3);
    const base = {
      type: 'shape' as const,
      shape: 'path' as const,
      path: d,
      x: lc.x - b.width / 2,
      y: lc.y - b.height / 2,
      width: b.width,
      height: b.height,
      rotation: layer.rotation,
      opacity: 1,
      locked: false,
      visible: true,
      flipX: false,
      flipY: false,
      shadow: null,
      strokeDash: null,
      cornerRadius: 0,
      role: 'graphic' as const,
    };
    const cut: ShapeLayer = { ...base, id: newId('shp'), name: 'CutContour (เส้นไดคัท)', fill: null, stroke: cfg.color, strokeWidth: cfg.strokeMm };
    const backing: ShapeLayer | null = cfg.backing ? { ...base, id: newId('shp'), name: 'ขอบขาวสติกเกอร์', fill: '#FFFFFF', stroke: null, strokeWidth: 0 } : null;
    try {
      await ed.addDieCut(layer.id, cut, backing);
      useApp.getState().toast('success', `เพิ่มเส้นไดคัท ${loops.length} เส้นแล้ว — ส่งออก PDF แล้วเส้นนี้เป็นสี spot CutContour (ไม่พิมพ์ลงภาพ)`);
      close();
    } catch (e) {
      reportError(e);
    }
  };

  const downloadSvg = async () => {
    if (!ed) return;
    const doc = ed.getDocument();
    const W = doc.size.widthMm;
    const H = doc.size.heightMm;
    const d = contoursToPath(worldLoops(), 1, 0, 0, 3);
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">\n  <title>CutContour — ${doc.name.replace(/[<&>"]/g, '')}</title>\n  <path id="CutContour" d="${d}" fill="none" stroke="${cfg.color}" stroke-width="${cfg.strokeMm}"/>\n</svg>\n`;
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const name = `${doc.name || 'งาน'}-เส้นไดคัท.svg`;
    try {
      if (bridge) await bridge.saveFile(await blob.arrayBuffer(), name, 'SVG', ['svg']);
      else downloadBlob(blob, name);
    } catch (e) {
      reportError(e, 'บันทึกไฟล์ไม่สำเร็จ');
    }
  };

  const area = loops ? contoursBounds(loops) : null;
  return (
    <Modal
      title="สร้างเส้นไดคัทสติกเกอร์"
      onClose={close}
      width={860}
      footer={
        <>
          <span className="muted small" style={{ marginRight: 'auto' }}>
            {area ? `เส้นตัด ${loops!.length} เส้น · กรอบ ${area.width.toFixed(1)}×${area.height.toFixed(1)} มม.` : failed ? '' : 'กำลังอ่านภาพ…'}
          </span>
          <button className="btn" onClick={close}>
            ยกเลิก
          </button>
          <button className="btn" disabled={!loops?.length} onClick={() => void downloadSvg()} title="ไฟล์ SVG ขนาดเท่างาน มีเฉพาะเส้นตัด (เวกเตอร์) สำหรับโปรแกรมเครื่องตัด">
            ดาวน์โหลดเส้นไดคัท (SVG)
          </button>
          <button className="btn primary" disabled={!loops?.length} onClick={() => void apply()}>
            เพิ่มเส้นไดคัทลงงาน
          </button>
        </>
      }
    >
      {!layer ? (
        <p>เลือกภาพบนงานก่อน แล้วกด "สร้างเส้นไดคัท" ในแถบคุณสมบัติ</p>
      ) : (
        <div className="stamp-grid">
          <div className="stamp-form">
            <Field label="รูปแบบเส้นตัด">
              <div className="seg">
                {(
                  [
                    ['contour', 'ตามรูปทรงภาพ'],
                    ['rect', 'สี่เหลี่ยมมุมมน'],
                    ['ellipse', 'วงกลม/วงรี'],
                  ] as const
                ).map(([id, label]) => (
                  <button key={id} className={cfg.mode === id ? 'on' : ''} onClick={() => set({ mode: id })}>
                    {label}
                  </button>
                ))}
              </div>
            </Field>
            {render && render.transparent < 0.01 && cfg.mode === 'contour' && (
              <p className="muted small" style={{ color: '#B42318' }}>
                ภาพนี้ไม่มีพื้นโปร่งใส เส้นตามรูปทรงจะเป็นแค่สี่เหลี่ยม — ตัดฉากหลังก่อน (แถบคุณสมบัติ → ลบพื้นหลัง / ตัดคนด้วย AI)
              </p>
            )}
            <Field label="ระยะขอบขาวรอบรูป (มม.)">
              <NumberInput value={cfg.offsetMm} min={0} max={20} step={0.5} onChange={(v) => set({ offsetMm: v })} />
            </Field>
            {cfg.mode === 'contour' && (
              <>
                <Field label="เชื่อมชิ้นที่ห่างกันไม่เกิน (มม.)" hint="0 = แต่ละชิ้นมีเส้นตัดของตัวเอง">
                  <NumberInput value={cfg.bridgeMm} min={0} max={30} step={0.5} onChange={(v) => set({ bridgeMm: v })} />
                </Field>
                <Field label="ความเรียบของเส้น">
                  <input type="range" min={0} max={12} value={cfg.smooth} onChange={(e) => set({ smooth: Number(e.target.value) })} />
                </Field>
              </>
            )}
            {cfg.mode === 'rect' && (
              <Field label="มุมโค้ง (มม.)">
                <NumberInput value={cfg.cornerMm} min={0} max={50} step={0.5} onChange={(v) => set({ cornerMm: v })} />
              </Field>
            )}
            <label className="check">
              <input type="checkbox" checked={cfg.backing} onChange={(e) => set({ backing: e.target.checked })} /> เพิ่มพื้นขาวใต้ภาพตามเส้นตัด (ขอบขาวสติกเกอร์)
            </label>
            <div className="row">
              <Field label="สีเส้นตัด">
                <input type="color" value={cfg.color} onChange={(e) => set({ color: e.target.value.toUpperCase() })} />
              </Field>
              <Field label="ความหนา (มม.)">
                <NumberInput value={cfg.strokeMm} min={0.05} max={2} step={0.05} digits={2} onChange={(v) => set({ strokeMm: v })} />
              </Field>
            </div>
            <p className="muted small">
              เส้นไดคัทเป็นเลเยอร์เส้น (path) แยกชื่อ "CutContour" เหนือภาพ — ส่งออก SVG ได้เป็นเวกเตอร์ หรือกด "ดาวน์โหลดเส้นไดคัท" ได้ไฟล์ที่มีเฉพาะเส้นตัด
              <br />
              ส่งออก PDF: เส้นนี้เป็นเส้นเวกเตอร์สี spot "CutContour" แยกจากภาพ (ไม่พิมพ์ลงภาพ) — ไฟล์ PNG/JPG/TIFF จะมีเส้นนี้ในภาพ ให้ซ่อนเลเยอร์ก่อนส่งออก · อย่าเปลี่ยนชื่อเลเยอร์ (ต้องขึ้นต้นด้วย CutContour) · จัดหน้าพิมพ์จากงานนี้ เส้นไดคัทจะถูกวางให้ทุกชิ้น
            </p>
          </div>
          <div className="stamp-preview">
            <div className="stamp-canvas">{failed ? <div className="muted small">{failed}</div> : render ? <canvas ref={canvas} style={{ maxWidth: VIEW, maxHeight: VIEW }} /> : <div className="muted small">กำลังอ่านภาพ…</div>}</div>
          </div>
        </div>
      )}
    </Modal>
  );
}
