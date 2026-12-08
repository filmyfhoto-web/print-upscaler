import { useEffect, useRef, useState } from 'react';
import { useApp } from '../store/app';
import { useEditor } from '../hooks';
import * as cmd from '../commands';
import { api } from '../lib/api';
import { isElectron } from '../lib/platform';
import { applyTheme, getTheme, type Theme } from '../lib/theme';

interface MenuItem {
  label: string;
  shortcut?: string;
  action: () => void;
  disabled?: boolean;
  sep?: boolean;
}

function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);
  return (
    <div className="menu" ref={ref}>
      <button className={`menu-btn ${open ? 'on' : ''}`} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open && (
        <div className="menu-pop">
          {items.map((it, i) =>
            it.sep ? (
              <hr key={i} />
            ) : (
              <button
                key={i}
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.action();
                }}
              >
                <span>{it.label}</span>
                {it.shortcut && <kbd>{it.shortcut}</kbd>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

const MOD = navigator.platform.toLowerCase().includes('mac') ? '⌘' : 'Ctrl+';

export function TopToolbar() {
  const s = useApp();
  const { ed } = useEditor();
  const has = !!ed;
  const sep = { label: '', action: () => {}, sep: true };
  return (
    <header className="top-toolbar">
      <div className="brand" title="NATTA AI DESIGN STUDIO — นัฐภรณ์ / NATTA GROUP">
        <span className="logo-mark">N</span>
        <span className="brand-text">
          NATTA <b>AI DESIGN STUDIO</b>
        </span>
      </div>
      {!isElectron && (
        <nav className="menus">
          <Menu
            label="ไฟล์"
            items={[
              { label: 'งานใหม่…', shortcut: `${MOD}N`, action: () => cmd.newDocument() },
              { label: 'เปิดไฟล์งาน…', shortcut: `${MOD}O`, action: () => void cmd.openFile() },
              { label: 'เปิดงานจากเซิร์ฟเวอร์…', action: () => s.openDialog(api.loggedIn ? 'projects' : 'login', { then: 'projects' }) },
              { label: 'เลือกเทมเพลต…', action: () => s.openDialog('templates') },
              sep,
              { label: 'บันทึก', shortcut: `${MOD}S`, action: () => void cmd.save(), disabled: !has },
              { label: 'บันทึกเป็นไฟล์ใหม่…', shortcut: `${MOD}Shift+S`, action: () => void cmd.save(true), disabled: !has },
              { label: 'บันทึกขึ้นเซิร์ฟเวอร์', action: () => void cmd.saveToCloud(), disabled: !has },
              { label: 'บันทึกเป็นเทมเพลต…', action: () => s.openDialog('saveTemplate'), disabled: !has },
              sep,
              { label: 'ส่งออกไฟล์งานพิมพ์…', shortcut: `${MOD}E`, action: () => cmd.exportDialog(), disabled: !has },
              { label: 'จัดหน้าพิมพ์ (หลายชิ้นต่อแผ่น)…', action: () => s.openDialog('imposition') },
              { label: 'ประมวลผลหลายภาพ…', action: () => s.openDialog('batch') },
              { label: 'ออกแบบป้ายด้วย AI…', action: () => s.openDialog('aiSign') },
              { label: 'ทำอะไรกับภาพนี้ (เริ่มจากภาพ)…', action: () => s.openDialog('imageHub') },
              { label: 'สร้างตรายาง…', action: () => s.openDialog('stamp') },
              { label: 'คลังกรอบรูป / ฉากหลัง…', action: () => s.openDialog('library') },
            ]}
          />
          <Menu
            label="แก้ไข"
            items={[
              { label: 'เลิกทำ', shortcut: `${MOD}Z`, action: () => void cmd.undo(), disabled: !ed?.canUndo },
              { label: 'ทำซ้ำ', shortcut: `${MOD}Shift+Z`, action: () => void cmd.redo(), disabled: !ed?.canRedo },
              sep,
              { label: 'คัดลอก', shortcut: `${MOD}C`, action: () => ed?.copy(), disabled: !has },
              { label: 'วาง', shortcut: `${MOD}V`, action: () => void ed?.paste(), disabled: !has },
              { label: 'ทำสำเนา', shortcut: `${MOD}D`, action: () => void ed?.duplicate(), disabled: !has },
              { label: 'ลบ', shortcut: 'Delete', action: () => ed?.deleteSelected(), disabled: !has },
              { label: 'เลือกทั้งหมด', shortcut: `${MOD}A`, action: () => ed?.selectAll(), disabled: !has },
              sep,
              { label: 'จัดกลุ่ม', shortcut: `${MOD}G`, action: () => ed?.group(), disabled: !has },
              { label: 'แยกกลุ่ม', shortcut: `${MOD}Shift+G`, action: () => ed?.ungroup(), disabled: !has },
              { label: 'แก้ลำดับสระ/วรรณยุกต์ไทย', action: () => s.toast('info', `แก้ไข ${ed?.fixThaiOrder() ?? 0} ข้อความ`), disabled: !has },
            ]}
          />
          <Menu
            label="มุมมอง"
            items={[
              { label: 'ซูมเข้า', shortcut: `${MOD}+`, action: () => ed?.zoomIn(), disabled: !has },
              { label: 'ซูมออก', shortcut: `${MOD}-`, action: () => ed?.zoomOut(), disabled: !has },
              { label: 'พอดีหน้าจอ', shortcut: `${MOD}0`, action: () => ed?.fit(), disabled: !has },
              { label: 'ขนาดจริง 100%', shortcut: `${MOD}1`, action: () => ed?.setZoomPercent(100), disabled: !has },
              sep,
              { label: `${ed?.showGrid ? '✓ ' : ''}กริด`, shortcut: `${MOD}'`, action: () => ed?.setView({ showGrid: !ed.showGrid }), disabled: !has },
              { label: `${ed?.snapEnabled ? '✓ ' : ''}Snap`, action: () => ed?.setView({ snapEnabled: !ed.snapEnabled }), disabled: !has },
              { label: `${ed?.showGuides ? '✓ ' : ''}เส้นไกด์`, shortcut: `${MOD};`, action: () => ed?.setView({ showGuides: !ed.showGuides }), disabled: !has },
              { label: `${ed?.showBleed ? '✓ ' : ''}เส้นตัด/ระยะตัดตก`, action: () => ed?.setView({ showBleed: !ed.showBleed }), disabled: !has },
              { label: `${ed?.showSafe ? '✓ ' : ''}Safe Zone`, action: () => ed?.setView({ showSafe: !ed.showSafe }), disabled: !has },
            ]}
          />
          <Menu
            label="ช่วยเหลือ"
            items={[
              { label: 'คีย์ลัด', action: () => s.openDialog('shortcuts') },
              { label: 'ตั้งค่าเซิร์ฟเวอร์', action: () => s.openDialog('settings') },
              { label: 'เกี่ยวกับโปรแกรม', action: () => s.openDialog('about') },
            ]}
          />
        </nav>
      )}
      <div className="quick">
        <button className="tb-btn" title={`งานใหม่ (${MOD}N)`} onClick={() => cmd.newDocument()}>
          <span className="ico">＋</span>ใหม่
        </button>
        <button className="tb-btn" title={`เปิด (${MOD}O)`} onClick={() => void cmd.openFile()}>
          <span className="ico">📂</span>เปิด
        </button>
        <button className="tb-btn" title={`บันทึก (${MOD}S)`} disabled={!has} onClick={() => void cmd.save()}>
          <span className="ico">💾</span>บันทึก
        </button>
        <button className="tb-btn" title="เทมเพลต" onClick={() => s.openDialog('templates')}>
          <span className="ico">▦</span>เทมเพลต
        </button>
        <button className="tb-btn" title="งานบนเซิร์ฟเวอร์" onClick={() => s.openDialog(api.loggedIn ? 'projects' : 'login', { then: 'projects' })}>
          <span className="ico">☁</span>งานทั้งหมด
        </button>
        <span className="tb-sep" />
        <button className="tb-btn" title={`เลิกทำ (${MOD}Z)`} disabled={!ed?.canUndo} onClick={() => void cmd.undo()}>
          <span className="ico">↶</span>
        </button>
        <button className="tb-btn" title={`ทำซ้ำ (${MOD}Shift+Z)`} disabled={!ed?.canRedo} onClick={() => void cmd.redo()}>
          <span className="ico">↷</span>
        </button>
        <span className="tb-sep" />
        <button className="tb-btn primary" title={`ส่งออก (${MOD}E)`} disabled={!has} onClick={() => cmd.exportDialog()}>
          <span className="ico">⇪</span>ส่งออก
        </button>
      </div>
      <div className="user-area">
        <ThemeToggle />
        {s.user ? (
          <>
            {s.user.role === 'admin' && (
              <>
                <button className="tb-btn" onClick={() => s.openDialog('users')}>
                  ผู้ใช้
                </button>
                <button className="tb-btn" onClick={() => s.openDialog('aiSettings')} title="ใส่ API Key และทดสอบการเชื่อมต่อ AI">
                  ตั้งค่า AI
                </button>
              </>
            )}
            <button className="tb-btn" onClick={() => s.openDialog('settings')} title="บัญชีและเซิร์ฟเวอร์">
              <span className="avatar">{s.user.displayName.slice(0, 1)}</span>
              {s.user.displayName}
              <span className="role">{s.user.role === 'admin' ? 'ผู้ดูแล' : 'พนักงาน'}</span>
            </button>
          </>
        ) : (
          <button className="tb-btn" onClick={() => s.openDialog('login')}>
            เข้าสู่ระบบ
          </button>
        )}
      </div>
    </header>
  );
}

function ThemeToggle() {
  const [t, setT] = useState<Theme>(getTheme);
  const set = (v: Theme) => {
    applyTheme(v);
    setT(v);
  };
  return (
    <div className="theme-toggle" role="group" aria-label="ธีมหน้าจอ">
      <button className={t === 'light' ? 'on' : ''} aria-pressed={t === 'light'} onClick={() => set('light')} title="Light Studio">
        สว่าง
      </button>
      <button className={t === 'dark' ? 'on' : ''} aria-pressed={t === 'dark'} onClick={() => set('dark')} title="Dark Studio">
        มืด
      </button>
    </div>
  );
}
