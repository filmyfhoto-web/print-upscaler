import { useEffect, useState } from 'react';
import { formatLength, documentPixelSize } from '@natta/shared';
import { useEditor, useActiveTab } from '../hooks';
import { useApp } from '../store/app';
import { api } from '../lib/api';

export function StatusBar() {
  const { ed } = useEditor();
  const tab = useActiveTab();
  const busy = useApp((s) => s.busy);
  const progress = useApp((s) => s.progress);
  const user = useApp((s) => s.user);
  const [, force] = useState(0);
  const [zoomText, setZoomText] = useState('');
  useEffect(() => (ed ? (ed.subscribePointer(() => force((n) => n + 1)) as () => void) : undefined), [ed]);
  useEffect(() => setZoomText(ed ? String(Math.round(ed.zoomPercent)) : ''), [ed, ed?.zoomPercent]);

  if (!ed) return <footer className="status-bar">{busy ?? 'พร้อมใช้งาน'}</footer>;
  const d = ed.doc;
  const px = documentPixelSize(d, d.size.dpi, false);
  const sel = ed.selectedLayer();
  return (
    <footer className="status-bar">
      <span title="ขนาดงานจริง">
        📐 {formatLength(d.size.widthMm, 'cm')} × {formatLength(d.size.heightMm, 'cm')}
      </span>
      <span title="ความละเอียดออกแบบ">
        {d.size.dpi} DPI · {px.width.toLocaleString()}×{px.height.toLocaleString()} px
      </span>
      {d.bleedMm > 0 && <span>ตัดตก {d.bleedMm} มม.</span>}
      <span className="mono" title="ตำแหน่งเมาส์ (มม.)">
        X {ed.pointer.x.toFixed(1)} · Y {ed.pointer.y.toFixed(1)} มม.
      </span>
      {sel && (
        <span className="mono" title="ขนาดวัตถุที่เลือก">
          ▣ {sel.width.toFixed(1)}×{sel.height.toFixed(1)} มม.
        </span>
      )}
      <span className="spacer" />
      {busy && (
        <span className="busy">
          <span className="spinner" /> {progress ? `${progress.label} (${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%)` : busy}
        </span>
      )}
      <span title={user ? `เชื่อมต่อ ${api.baseUrl}` : 'ทำงานแบบออฟไลน์'}>
        <span className={`dot ${user ? 'ok' : 'off'}`} /> {user ? 'ออนไลน์' : 'ออฟไลน์'}
      </span>
      {tab?.savedAt && <span>บันทึก {new Date(tab.savedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}</span>}
      <span className="zoom">
        <button className="icon-btn tiny" onClick={() => ed.zoomOut()} title="ซูมออก">
          −
        </button>
        <input
          className="zoom-input"
          value={zoomText}
          onChange={(e) => setZoomText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const v = Number(zoomText);
              if (v > 0) ed.setZoomPercent(v);
            }
          }}
          title="ซูม % (100% = ขนาดจริงบนจอ)"
        />
        %
        <button className="icon-btn tiny" onClick={() => ed.zoomIn()} title="ซูมเข้า">
          +
        </button>
        <button className="btn tiny" onClick={() => ed.fit()} title="พอดีหน้าจอ">
          พอดี
        </button>
      </span>
    </footer>
  );
}
