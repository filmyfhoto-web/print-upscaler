import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../store/app';

/** แถบเตือนเมื่อเซิร์ฟเวอร์ API เก่ากว่าหน้าจอ (เช่น Deploy หน้าเว็บแล้วแต่ยังไม่ได้ Deploy API) */
export function ServerOutdatedBanner() {
  const [msg, setMsg] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let alive = true;
    const check = (force: boolean) =>
      void api.outdatedMessage(force).then((m) => {
        if (alive) setMsg(m);
      });
    check(true);
    const t = window.setInterval(() => check(true), 5 * 60_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  if (!msg || hidden) return null;
  return (
    <div className="server-outdated" role="alert">
      <span>⚠ {msg}</span>
      <button
        className="btn small"
        onClick={() =>
          void api.outdatedMessage(true).then((m) => {
            setMsg(m);
            if (!m) useApp.getState().toast('success', 'เซิร์ฟเวอร์ API เป็นรุ่นล่าสุดแล้ว');
          })
        }
      >
        ตรวจอีกครั้ง
      </button>
      <button className="btn small" onClick={() => setHidden(true)} aria-label="ซ่อนข้อความเตือน">
        ✕
      </button>
    </div>
  );
}

