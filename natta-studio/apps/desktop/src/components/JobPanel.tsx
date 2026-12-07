import { useEffect, useState } from 'react';
import { PROJECT_STATUS_LABELS, type ProjectMeta, type RevisionSummary } from '@natta/shared';
import { useActiveTab } from '../hooks';
import { useApp, reportError, runBusy } from '../store/app';
import { api } from '../lib/api';
import { saveToCloud } from '../commands';
import { openCloud } from '../lib/project';
import { Field, Section } from './ui';

export function JobPanel() {
  const tab = useActiveTab();
  const user = useApp((s) => s.user);
  const [revs, setRevs] = useState<RevisionSummary[]>([]);
  const cloudId = tab?.meta.cloudId;

  const loadRevs = () => {
    if (cloudId && user) api.listRevisions(cloudId).then(setRevs).catch(() => setRevs([]));
    else setRevs([]);
  };
  useEffect(loadRevs, [cloudId, user, tab?.savedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!tab) return <div className="empty">ยังไม่มีงานที่เปิดอยู่</div>;
  const set = (patch: Partial<ProjectMeta>) => {
    useApp.getState().updateTab(tab.id, { meta: { ...tab.meta, ...patch } });
    tab.controller.dirty = true;
  };

  const restore = (rev: RevisionSummary) =>
    runBusy('กำลังเปิดฉบับแก้ไขเดิม…', async () => {
      if (!cloudId) return;
      if (!confirm(`ย้อนงานกลับไปเป็นฉบับวันที่ ${new Date(rev.createdAt).toLocaleString('th-TH')}? (ยกเลิกได้ด้วย Ctrl+Z)`)) return;
      const doc = await api.getRevision(cloudId, rev.id);
      await tab.controller.replaceDocument(doc, { keepHistory: true });
      useApp.getState().toast('info', 'ย้อนกลับแล้ว — กดบันทึกเพื่อยืนยัน');
    });

  return (
    <div className="job">
      <Section title="ข้อมูลงาน">
        <Field label="เลขที่งาน">
          <input type="text" value={tab.meta.jobNo || (cloudId ? '' : 'ออกให้อัตโนมัติเมื่อบันทึกขึ้นเซิร์ฟเวอร์')} readOnly />
        </Field>
        <Field label="ชื่อลูกค้า">
          <input type="text" value={tab.meta.customerName} onChange={(e) => set({ customerName: e.target.value })} />
        </Field>
        <Field label="สถานะงาน">
          <select value={tab.meta.status} onChange={(e) => set({ status: e.target.value as ProjectMeta['status'] })}>
            {Object.entries(PROJECT_STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="หมายเหตุ">
          <textarea rows={3} value={tab.meta.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
        <p className="muted small">ข้อมูลลูกค้าเก็บในไฟล์งานและเซิร์ฟเวอร์ของร้านเท่านั้น ไม่ถูกส่งให้ AI</p>
        <div className="row">
          <button className="btn primary" onClick={() => void saveToCloud()}>
            {cloudId ? 'บันทึกขึ้นเซิร์ฟเวอร์' : 'บันทึกขึ้นเซิร์ฟเวอร์ (ออกเลขที่งาน)'}
          </button>
          {cloudId && (
            <button
              className="btn"
              onClick={() =>
                void runBusy('กำลังทำสำเนางาน…', async () => {
                  const r = await api.duplicateProject(cloudId);
                  await openCloud(r.id);
                  useApp.getState().toast('success', `สร้างสำเนาแล้ว เลขที่ ${r.jobNo}`);
                })
              }
            >
              ทำสำเนางาน
            </button>
          )}
        </div>
        {tab.filePath && <div className="muted small">ไฟล์: {tab.filePath}</div>}
        {tab.savedAt && <div className="muted small">บันทึกล่าสุด {new Date(tab.savedAt).toLocaleTimeString('th-TH')}</div>}
      </Section>
      <Section title={`ประวัติการแก้ไข (${revs.length})`}>
        {!cloudId && <p className="muted small">ประวัติการแก้ไขเก็บบนเซิร์ฟเวอร์ — บันทึกงานขึ้นเซิร์ฟเวอร์ก่อน</p>}
        <ul className="rev-list">
          {revs.map((r) => (
            <li key={r.id}>
              <div>
                <b>{new Date(r.createdAt).toLocaleString('th-TH')}</b>
                <div className="muted small">
                  {r.note} · {r.createdBy}
                </div>
              </div>
              <button className="btn tiny" onClick={() => void restore(r).catch(reportError)}>
                เปิดฉบับนี้
              </button>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
