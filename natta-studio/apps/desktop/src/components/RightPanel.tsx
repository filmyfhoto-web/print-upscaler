import { useRef, useState } from 'react';
import { useApp, type RightPanel as P } from '../store/app';
import { PropertiesPanel } from './PropertiesPanel';
import { LayersPanel } from './LayersPanel';
import { AiPanel } from './AiPanel';
import { LibraryPanel } from './LibraryPanel';
import { JobPanel } from './JobPanel';

/** ความกว้างแถบขวา: ลากขอบซ้ายเพื่อปรับ (จำไว้ในเครื่อง) · ดับเบิลคลิกขอบ = ค่าเริ่มต้น */
const WIDTH_KEY = 'natta.rightPanelWidth';
export const PANEL_MIN = 300;
export const PANEL_MAX = 620;
export const PANEL_DEFAULT = 380;
const clampW = (w: number) => Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, w)));
function savedWidth(): number {
  const v = Number(localStorage.getItem(WIDTH_KEY));
  return Number.isFinite(v) && v > 0 ? clampW(v) : PANEL_DEFAULT;
}

const TABS: Array<[P, string]> = [
  ['properties', 'คุณสมบัติ'],
  ['layers', 'เลเยอร์'],
  ['ai', 'AI'],
  ['library', 'คลัง'],
  ['job', 'งาน'],
];

export function RightPanel() {
  const panel = useApp((s) => s.rightPanel);
  const set = useApp((s) => s.setRightPanel);
  const [width, setWidth] = useState(savedWidth);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const apply = (w: number) => {
    const c = clampW(w);
    setWidth(c);
    localStorage.setItem(WIDTH_KEY, String(c));
  };
  return (
    <aside className="right-panel" style={{ width }}>
      <div
        className="rp-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="ปรับความกว้างแถบขวา"
        aria-valuenow={width}
        aria-valuemin={PANEL_MIN}
        aria-valuemax={PANEL_MAX}
        tabIndex={0}
        title="ลากเพื่อปรับความกว้าง · ดับเบิลคลิก = ค่าเริ่มต้น"
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, w: width };
          e.currentTarget.setPointerCapture(e.pointerId);
          document.body.classList.add('resizing-x');
        }}
        onPointerMove={(e) => {
          if (drag.current) apply(drag.current.w + (drag.current.x - e.clientX));
        }}
        onPointerUp={() => {
          drag.current = null;
          document.body.classList.remove('resizing-x');
        }}
        onDoubleClick={() => apply(PANEL_DEFAULT)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') apply(width + 20);
          if (e.key === 'ArrowRight') apply(width - 20);
        }}
      />
      <nav className="panel-tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={panel === id ? 'on' : ''} onClick={() => set(id)}>
            {label}
          </button>
        ))}
      </nav>
      <div className="panel-body">
        {panel === 'properties' && <PropertiesPanel />}
        {panel === 'layers' && <LayersPanel />}
        {panel === 'ai' && <AiPanel />}
        {panel === 'library' && <LibraryPanel />}
        {panel === 'job' && <JobPanel />}
      </div>
    </aside>
  );
}
