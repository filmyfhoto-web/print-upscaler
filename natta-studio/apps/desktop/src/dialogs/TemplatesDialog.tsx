import { useEffect, useState } from 'react';
import { BUILTIN_TEMPLATES, TEMPLATE_CATEGORIES, type DesignDocument } from '@natta/shared';
import { Modal } from '../components/ui';
import { useApp, reportError, runBusy } from '../store/app';
import { api, type TemplateList } from '../lib/api';
import { renderPreview } from '../editor/export';
import { loadDocumentFonts } from '../lib/project';

interface Item {
  id: string;
  name: string;
  category: string;
  description: string;
  custom: boolean;
  build?: () => DesignDocument;
}

export function TemplatesDialog() {
  const { closeDialog, openTab, user, dialogProps } = useApp();
  const [cat, setCat] = useState<string>(typeof dialogProps.category === 'string' ? dialogProps.category : 'all');
  const [custom, setCustom] = useState<TemplateList['custom']>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});

  useEffect(() => {
    if (user) api.listTemplates().then((t) => setCustom(t.custom)).catch(() => setCustom([]));
  }, [user]);

  const items: Item[] = [
    ...BUILTIN_TEMPLATES.map((t) => ({ id: t.id, name: t.name, category: t.category, description: t.description, custom: false, build: t.build })),
    ...custom.map((t) => ({ id: t.id, name: t.name, category: t.category, description: t.description, custom: true })),
  ];
  const shown = items.filter((i) => cat === 'all' || i.category === cat);

  // ภาพตัวอย่าง: เทมเพลตในตัวเรนเดอร์จากเอกสารจริง, เทมเพลตของร้านใช้ภาพย่อจากเซิร์ฟเวอร์
  useEffect(() => {
    let alive = true;
    (async () => {
      for (const i of shown) {
        if (previews[i.id]) continue;
        let url = '';
        try {
          if (i.build) url = await renderPreview(i.build(), 320);
          else if (custom.find((c) => c.id === i.id)?.hasThumbnail) url = await api.templateThumb(i.id).catch(() => '');
        } catch {
          url = '';
        }
        if (!alive) return;
        setPreviews((p) => ({ ...p, [i.id]: url }));
      }
    })();
    return () => {
      alive = false;
    };
  }, [cat, custom.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const use = (i: Item) =>
    runBusy('กำลังเปิดเทมเพลต…', async () => {
      const doc = i.build ? i.build() : (await api.getTemplate(i.id)).document;
      await loadDocumentFonts(doc);
      openTab(doc);
      closeDialog();
    });

  const remove = async (i: Item) => {
    if (!confirm(`ลบเทมเพลต "${i.name}"?`)) return;
    try {
      await api.deleteTemplate(i.id);
      setCustom(custom.filter((c) => c.id !== i.id));
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <Modal title="เลือกเทมเพลต" onClose={closeDialog} width={980}>
      <div className="templates">
        <nav className="tpl-cats">
          <button className={cat === 'all' ? 'on' : ''} onClick={() => setCat('all')}>
            ทั้งหมด ({items.length})
          </button>
          {TEMPLATE_CATEGORIES.map((c) => (
            <button key={c.id} className={cat === c.id ? 'on' : ''} onClick={() => setCat(c.id)}>
              {c.label} ({items.filter((i) => i.category === c.id).length})
            </button>
          ))}
        </nav>
        <div className="tpl-grid">
          {shown.map((i) => (
            <div key={i.id} className="tpl" onDoubleClick={() => void use(i)}>
              <div className="tpl-thumb">{previews[i.id] ? <img src={previews[i.id]} alt={i.name} /> : <span className="muted">กำลังสร้างภาพตัวอย่าง…</span>}</div>
              <div className="tpl-name">
                {i.name} {i.custom && <span className="tag blue">ของร้าน</span>}
              </div>
              <div className="muted small">{i.description}</div>
              <div className="row">
                <button className="btn small primary" onClick={() => void use(i)}>
                  ใช้เทมเพลตนี้
                </button>
                {i.custom && user?.role === 'admin' && (
                  <button className="btn small" onClick={() => void remove(i)}>
                    ลบ
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
      {!user && <p className="muted small">เข้าสู่ระบบเพื่อดูเทมเพลตที่ร้านบันทึกไว้</p>}
    </Modal>
  );
}
