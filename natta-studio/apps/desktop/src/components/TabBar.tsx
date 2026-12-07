import { useApp, type Tab } from '../store/app';
import { useEditor } from '../hooks';
import { save } from '../commands';

function TabTitle({ tab }: { tab: Tab }) {
  // ติดตามสถานะแก้ไขของแท็บที่เปิดอยู่
  useEditor();
  const dirty = tab.controller.dirty;
  return (
    <span className="tab-title" title={tab.filePath ?? tab.controller.doc.name}>
      {tab.meta.jobNo && <span className="jobno">{tab.meta.jobNo}</span>}
      {tab.controller.doc.name}
      {dirty && <span className="dirty" title="ยังไม่ได้บันทึก">●</span>}
    </span>
  );
}

export function TabBar() {
  const { tabs, activeId, setActive, closeTab, openDialog } = useApp();
  const close = async (t: Tab) => {
    if (t.controller.dirty) {
      const ok = confirm(`งาน "${t.controller.doc.name}" ยังไม่ได้บันทึก ต้องการบันทึกก่อนปิดหรือไม่?\n\nตกลง = บันทึก · ยกเลิก = ปิดโดยไม่บันทึก`);
      if (ok) {
        setActive(t.id);
        await save();
        if (t.controller.dirty) return;
      }
    }
    closeTab(t.id);
  };
  return (
    <div className="tab-bar" role="tablist">
      {tabs.map((t) => (
        <div
          key={t.id}
          role="tab"
          aria-selected={t.id === activeId}
          className={`tab ${t.id === activeId ? 'active' : ''}`}
          onClick={() => setActive(t.id)}
          onAuxClick={(e) => e.button === 1 && void close(t)}
        >
          <TabTitle tab={t} />
          <button
            className="tab-close"
            aria-label="ปิดแท็บ"
            onClick={(e) => {
              e.stopPropagation();
              void close(t);
            }}
          >
            ✕
          </button>
        </div>
      ))}
      <button className="tab-add" title="งานใหม่" onClick={() => openDialog('new')}>
        ＋
      </button>
    </div>
  );
}
