import { useEffect, useRef, useState } from 'react';
import type { Tab } from '../store/app';
import { reportError } from '../store/app';
import { importImages } from '../commands';
import { useEditor } from '../hooks';
import type { EditorController } from '../editor/EditorController';

const RULER = 22;

/** ไม้บรรทัด (หน่วย ซม./มม. ตามระดับซูม) — ลากจากไม้บรรทัดเพื่อสร้างเส้นไกด์ */
function Ruler({ ed, orientation, length }: { ed: EditorController; orientation: 'h' | 'v'; length: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEditor();
  const c = ed.canvas;
  useEffect(() => {
    const el = ref.current;
    if (!el || !c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = orientation === 'h' ? length : RULER;
    const h = orientation === 'h' ? RULER : length;
    el.width = w * dpr;
    el.height = h * dpr;
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    const ctx = el.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#F4F6F9';
    ctx.fillRect(0, 0, w, h);
    const v = c.viewportTransform;
    const z = v[0];
    const off = orientation === 'h' ? v[4] : v[5];
    // เลือกระยะห่างขีดให้อ่านง่าย (มม.)
    const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
    const major = steps.find((s) => s * z >= 60) ?? 10000;
    const minor = major / (String(major).startsWith('5') ? 5 : major >= 10 ? 10 : 2);
    const start = Math.floor(-off / z / minor) * minor;
    const end = (length - off) / z;
    ctx.strokeStyle = '#9AA5B1';
    ctx.fillStyle = '#486581';
    ctx.font = '10px Sarabun, sans-serif';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let mm = start; mm <= end; mm += minor) {
      const p = Math.round(off + mm * z) + 0.5;
      const isMajor = Math.abs(mm / major - Math.round(mm / major)) < 1e-6;
      const len = isMajor ? RULER : RULER * 0.35;
      if (orientation === 'h') {
        ctx.moveTo(p, RULER);
        ctx.lineTo(p, RULER - len);
      } else {
        ctx.moveTo(RULER, p);
        ctx.lineTo(RULER - len, p);
      }
      if (isMajor) {
        const label = major >= 10 ? `${Math.round(mm / 10)}` : `${Math.round(mm)}`;
        if (orientation === 'h') ctx.fillText(label, p + 3, 10);
        else {
          ctx.save();
          ctx.translate(10, p + 3);
          ctx.rotate(-Math.PI / 2);
          ctx.fillText(label, -ctx.measureText(label).width - 3, 0);
          ctx.restore();
        }
      }
    }
    ctx.stroke();
    // ตำแหน่งเมาส์
    const pm = orientation === 'h' ? ed.pointer.x : ed.pointer.y;
    const pp = off + pm * z;
    ctx.strokeStyle = '#E03131';
    ctx.beginPath();
    if (orientation === 'h') {
      ctx.moveTo(pp, 0);
      ctx.lineTo(pp, RULER);
    } else {
      ctx.moveTo(0, pp);
      ctx.lineTo(RULER, pp);
    }
    ctx.stroke();
    ctx.strokeStyle = '#D9E2EC';
    ctx.beginPath();
    if (orientation === 'h') {
      ctx.moveTo(0, RULER - 0.5);
      ctx.lineTo(w, RULER - 0.5);
    } else {
      ctx.moveTo(RULER - 0.5, 0);
      ctx.lineTo(RULER - 0.5, h);
    }
    ctx.stroke();
  });
  // วาดใหม่เมื่อเมาส์ขยับ
  const [, force] = useState(0);
  useEffect(() => ed.subscribePointer(() => force((n) => n + 1)) as () => void, [ed]);

  return (
    <canvas
      ref={ref}
      className={`ruler ruler-${orientation}`}
      title="ลากเพื่อสร้างเส้นไกด์ · ดับเบิลคลิกเส้นไกด์บนงานเพื่อลบ (ลากออกนอกงาน)"
      onMouseDown={(e) => {
        if (!c) return;
        const rect = (e.target as HTMLElement).getBoundingClientRect();
        const v = c.viewportTransform;
        const pos = orientation === 'h' ? (e.clientY - rect.top - RULER) / v[3] : (e.clientX - rect.left - RULER) / v[0];
        // ไม้บรรทัดแนวนอนสร้างเส้นไกด์แนวนอน
        const idx = ed.addGuide(orientation === 'h' ? 'h' : 'v', orientation === 'h' ? -v[5] / v[3] + pos : -v[4] / v[0] + pos);
        ed.startGuideDrag(idx);
        window.addEventListener('mouseup', () => setTimeout(() => ed.endGuideDrag(), 0), { once: true });
      }}
    />
  );
}

export function CanvasView({ tab, active }: { tab: Tab; active: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const canvasEl = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [dragOver, setDragOver] = useState(false);
  const [mounted, setMounted] = useState(false);
  const ed = tab.controller;

  useEffect(() => {
    if (!host.current || !canvasEl.current) return;
    let cancelled = false;
    ed.mount(canvasEl.current, host.current)
      .then(() => !cancelled && setMounted(true))
      .catch((e) => reportError(e, 'เปิดงานไม่สำเร็จ'));
    const ro = new ResizeObserver(() => host.current && setSize({ w: host.current.clientWidth, h: host.current.clientHeight }));
    ro.observe(host.current);
    return () => {
      cancelled = true;
      ro.disconnect();
    };
  }, [ed]);

  return (
    <div className={`canvas-wrap ${active ? '' : 'inactive'}`}>
      <div className="ruler-corner" title="หน่วย: ซม. (ซูมมากเป็น มม.)">ซม.</div>
      {mounted && <Ruler ed={ed} orientation="h" length={size.w} />}
      {mounted && <Ruler ed={ed} orientation="v" length={size.h} />}
      <div
        ref={host}
        className={`canvas-host ${dragOver ? 'drag' : ''}`}
        onDragOver={(e) => {
          if ([...e.dataTransfer.items].some((i) => i.kind === 'file')) {
            e.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
          if (files.length) void importImages(files);
        }}
      >
        <canvas ref={canvasEl} />
      </div>
    </div>
  );
}
