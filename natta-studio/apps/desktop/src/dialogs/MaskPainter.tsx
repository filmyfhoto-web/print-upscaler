import { useEffect, useRef, useState } from 'react';
import { Modal } from '../components/ui';
import { assets } from '../lib/assets';

/**
 * ระบายพื้นที่ที่ต้องการให้ AI แก้ไข
 * ผลลัพธ์: PNG mask ขนาดเท่าภาพ — ทึบ = คงเดิม, โปร่งใส = ให้ AI แก้ไข
 */
export function MaskPainter(props: { assetId: string; onClose: () => void; onApply: (maskDataUrl: string) => void }) {
  const view = useRef<HTMLCanvasElement>(null);
  const paint = useRef<HTMLCanvasElement | null>(null);
  const img = useRef<HTMLImageElement | null>(null);
  const [brush, setBrush] = useState(40);
  const [ready, setReady] = useState(false);
  const [painted, setPainted] = useState(false);
  const drawing = useRef(false);

  useEffect(() => {
    let alive = true;
    void assets.load(props.assetId).then((a) => {
      const im = new Image();
      im.onload = () => {
        if (!alive) return;
        img.current = im;
        const max = 720;
        const s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
        const c = view.current!;
        c.width = Math.round(im.naturalWidth * s);
        c.height = Math.round(im.naturalHeight * s);
        const p = document.createElement('canvas');
        p.width = c.width;
        p.height = c.height;
        paint.current = p;
        setReady(true);
        redraw();
      };
      im.src = a.url;
    });
    return () => {
      alive = false;
    };
  }, [props.assetId]); // eslint-disable-line react-hooks/exhaustive-deps

  function redraw() {
    const c = view.current;
    if (!c || !img.current || !paint.current) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(img.current, 0, 0, c.width, c.height);
    ctx.globalAlpha = 0.55;
    ctx.drawImage(paint.current, 0, 0);
    ctx.globalAlpha = 1;
  }

  function dot(e: React.PointerEvent) {
    const c = view.current!;
    const r = c.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * c.width;
    const y = ((e.clientY - r.top) / r.height) * c.height;
    const p = paint.current!.getContext('2d')!;
    p.fillStyle = '#E03131';
    p.beginPath();
    p.arc(x, y, brush / 2, 0, Math.PI * 2);
    p.fill();
    setPainted(true);
    redraw();
  }

  function apply() {
    const im = img.current!;
    const p = paint.current!;
    const out = document.createElement('canvas');
    out.width = im.naturalWidth;
    out.height = im.naturalHeight;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(p, 0, 0, out.width, out.height);
    props.onApply(out.toDataURL('image/png'));
  }

  return (
    <Modal
      title="ระบายพื้นที่ที่ต้องการให้ AI แก้ไข"
      onClose={props.onClose}
      width={800}
      footer={
        <>
          <button
            className="btn"
            onClick={() => {
              paint.current?.getContext('2d')?.clearRect(0, 0, paint.current.width, paint.current.height);
              setPainted(false);
              redraw();
            }}
          >
            ล้าง
          </button>
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>
            ยกเลิก
          </button>
          <button className="btn primary" disabled={!painted} onClick={apply}>
            ส่งให้ AI แก้ไข
          </button>
        </>
      }
    >
      <div className="row">
        <span>ขนาดแปรง</span>
        <input type="range" min={5} max={200} value={brush} onChange={(e) => setBrush(Number(e.target.value))} />
        <span className="muted small">{brush}px</span>
      </div>
      <p className="muted small">พื้นที่สีแดงจะถูก AI แก้ไข ส่วนที่เหลือคงพิกเซลต้นฉบับทุกจุด (ไม่ใส่ข้อความลงในภาพ)</p>
      {!ready && <div className="muted">กำลังโหลดภาพ…</div>}
      <canvas
        ref={view}
        className="mask-canvas"
        onPointerDown={(e) => {
          drawing.current = true;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          dot(e);
        }}
        onPointerMove={(e) => drawing.current && dot(e)}
        onPointerUp={() => (drawing.current = false)}
      />
    </Modal>
  );
}
