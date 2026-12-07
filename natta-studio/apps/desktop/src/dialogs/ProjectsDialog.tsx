import { useEffect, useState } from 'react';
import { PROJECT_STATUS_LABELS, type ProjectSummary } from '@natta/shared';
import { Modal } from '../components/ui';
import { useApp, reportError, runBusy } from '../store/app';
import { api } from '../lib/api';
import { openCloud } from '../lib/project';

export function ProjectsDialog() {
  const { closeDialog, user } = useApp();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [list, setList] = useState<ProjectSummary[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setList(await api.listProjects(q, status));
    } catch (e) {
      reportError(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [q, status]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true;
    (async () => {
      for (const p of list) {
        if (!p.hasThumbnail || thumbs[p.id]) continue;
        const u = await api.projectThumb(p.id).catch(() => '');
        if (!alive) return;
        setThumbs((t) => ({ ...t, [p.id]: u }));
      }
    })();
    return () => {
      alive = false;
    };
  }, [list]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (p: ProjectSummary) =>
    runBusy(`กำลังเปิดงาน ${p.jobNo}…`, async () => {
      const already = useApp.getState().tabs.find((t) => t.meta.cloudId === p.id);
      if (already) useApp.getState().setActive(already.id);
      else await openCloud(p.id);
      closeDialog();
    });

  const dup = (p: ProjectSummary) =>
    runBusy('กำลังทำสำเนา…', async () => {
      const r = await api.duplicateProject(p.id);
      useApp.getState().toast('success', `สร้างสำเนาแล้ว เลขที่ ${r.jobNo}`);
      await load();
    });

  const del = async (p: ProjectSummary) => {
    if (!confirm(`ลบงาน ${p.jobNo} "${p.name}"? (ผู้ดูแลระบบกู้คืนได้จากฐานข้อมูล)`)) return;
    try {
      await api.deleteProject(p.id);
      await load();
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <Modal title="งานทั้งหมดบนเซิร์ฟเวอร์" onClose={closeDialog} width={1000}>
      <div className="row">
        <input type="search" placeholder="ค้นหา เลขที่งาน / ชื่องาน / ชื่อลูกค้า" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} autoFocus />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">ทุกสถานะ</option>
          {Object.entries(PROJECT_STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {loading && <div className="muted">กำลังโหลด…</div>}
      <table className="projects">
        <thead>
          <tr>
            <th></th>
            <th>เลขที่งาน</th>
            <th>ชื่องาน</th>
            <th>ลูกค้า</th>
            <th>สถานะ</th>
            <th>แก้ไขล่าสุด</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {list.map((p) => (
            <tr key={p.id} onDoubleClick={() => void open(p)}>
              <td className="pthumb">{thumbs[p.id] ? <img src={thumbs[p.id]} alt="" /> : null}</td>
              <td className="mono">{p.jobNo}</td>
              <td>{p.name}</td>
              <td>{p.customerName}</td>
              <td>
                <span className={`status s-${p.status}`}>{PROJECT_STATUS_LABELS[p.status as keyof typeof PROJECT_STATUS_LABELS] ?? p.status}</span>
              </td>
              <td className="small">
                {new Date(p.updatedAt).toLocaleString('th-TH')}
                <div className="muted">{p.createdBy}</div>
              </td>
              <td className="actions">
                <button className="btn tiny primary" onClick={() => void open(p)}>
                  เปิด
                </button>
                <button className="btn tiny" onClick={() => void dup(p)}>
                  สำเนา
                </button>
                {user?.role === 'admin' && (
                  <button className="btn tiny" onClick={() => void del(p)}>
                    ลบ
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!loading && list.length === 0 && <div className="empty">ไม่พบงาน</div>}
    </Modal>
  );
}
