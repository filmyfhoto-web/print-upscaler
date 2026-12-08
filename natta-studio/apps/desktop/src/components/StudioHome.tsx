import { useEffect, useState } from 'react';
import { MODULE_GROUPS, enabledModules, type ModuleGroup, type StudioModule } from '@natta/shared';
import { useApp, reportError } from '../store/app';
import { api } from '../lib/api';
import * as cmd from '../commands';

const STATUS_LABEL: Record<StudioModule['status'], string> = {
  ready: 'พร้อมใช้',
  partial: 'ใช้ได้บางส่วน',
  planned: 'กำลังพัฒนา',
};

/** เรียกคำสั่งของโมดูล — ผูกกับฟังก์ชันที่มีอยู่จริงในโปรแกรมเท่านั้น */
export async function runModule(m: StudioModule) {
  const s = useApp.getState();
  if (m.status === 'planned' || m.action.kind === 'none') return;
  if (m.needsServer && !api.loggedIn) {
    s.openDialog('login', m.action.kind === 'openDialog' && m.action.dialog === 'projects' ? { then: 'projects' } : {});
    return;
  }
  const a = m.action;
  try {
    switch (a.kind) {
      case 'newDocument':
        s.openDialog('new');
        break;
      case 'templates':
        s.openDialog('templates', a.category ? { category: a.category } : {});
        break;
      case 'photoEdit':
        await cmd.openPhotoForEditing(a.panel);
        break;
      case 'openDialog':
        s.openDialog(a.dialog, a.props ?? {});
        break;
      case 'library':
        // คลังอยู่ในแถบขวาของเอดิเตอร์ — เปิดงานเปล่าถ้ายังไม่มีงาน
        if (!s.tabs.length) cmd.quickNew();
        useApp.getState().setRightPanel('library');
        break;
      case 'photoLab':
        s.setPhotoLab(true);
        break;
      case 'aiPanel':
        if (!s.tabs.length) cmd.quickNew();
        useApp.getState().setRightPanel('ai');
        break;
    }
  } catch (e) {
    reportError(e);
  }
}

/** ดึง Feature Flags จากเซิร์ฟเวอร์ (ถ้าเชื่อมต่อไม่ได้ ใช้ค่าเริ่มต้น: เปิดทุกโมดูล) */
export function useDisabledModules(): string[] {
  const [off, setOff] = useState<string[]>([]);
  useEffect(() => {
    api
      .features()
      .then((f) => setOff(f.disabledModules))
      .catch(() => setOff([]));
  }, []);
  return off;
}

export function StudioSidebar(props: { group: ModuleGroup | 'all'; onGroup: (g: ModuleGroup | 'all') => void; modules: StudioModule[] }) {
  return (
    <nav className="studio-sidebar" aria-label="เมนูหลัก">
      <button className={`side-group ${props.group === 'all' ? 'on' : ''}`} onClick={() => props.onGroup('all')}>
        หน้าหลัก
      </button>
      {MODULE_GROUPS.map((g) => {
        const items = props.modules.filter((m) => m.group === g.id);
        if (!items.length) return null;
        return (
          <div key={g.id} className="side-section">
            <button className={`side-group ${props.group === g.id ? 'on' : ''}`} onClick={() => props.onGroup(g.id)}>
              {g.label}
            </button>
            {items.map((m) => (
              <button
                key={m.id}
                className={`side-item ${m.status}`}
                disabled={m.status === 'planned'}
                title={`${STATUS_LABEL[m.status]} — ${m.note}`}
                onClick={() => void runModule(m)}
              >
                <span className="ico">{m.icon}</span>
                <span className="lbl">{m.label}</span>
                {m.status !== 'ready' && <span className={`side-dot ${m.status}`} aria-label={STATUS_LABEL[m.status]} />}
              </button>
            ))}
          </div>
        );
      })}
    </nav>
  );
}

/** คำอธิบายสั้นบนการ์ด (ประโยคแรก) — รายละเอียดเต็มและข้อจำกัดดูได้จากคำแนะนำเมื่อชี้ที่การ์ด */
export function shortNote(note: string): string {
  const first = note.split(/ — | · |: /)[0]!.trim();
  return first.length > 90 ? `${first.slice(0, 88)}…` : first;
}

export function ModuleGrid(props: { group: ModuleGroup | 'all'; modules: StudioModule[] }) {
  const groups = MODULE_GROUPS.filter((g) => props.group === 'all' || g.id === props.group);
  return (
    <div className="module-grid">
      {groups.map((g) => {
        const items = props.modules.filter((m) => m.group === g.id);
        if (!items.length) return null;
        return (
          <section key={g.id}>
            <h3>{g.label}</h3>
            <div className="module-cards">
              {items.map((m) => (
                <button key={m.id} className={`module-card ${m.status}`} disabled={m.status === 'planned'} title={`${STATUS_LABEL[m.status]} — ${m.note}`} onClick={() => void runModule(m)}>
                  <div className="row">
                    <span className="ico">{m.icon}</span>
                    <strong>{m.label}</strong>
                    <span className="spacer" />
                    <span className={`badge ${m.status}`}>{STATUS_LABEL[m.status]}{m.status === 'planned' && m.phase ? ` · Phase ${m.phase}` : ''}</span>
                  </div>
                  <div className="muted small card-note">{shortNote(m.note)}</div>
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function useStudioModules() {
  const off = useDisabledModules();
  return enabledModules(off);
}
