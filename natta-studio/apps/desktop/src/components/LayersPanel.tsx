import { useState } from 'react';
import { useEditor } from '../hooks';

const ICON: Record<string, string> = { text: 'T', image: '🖼', shape: '◆', group: '▣' };
const ROLE: Record<string, string> = { background: 'พื้นหลัง', photo: 'ภาพ', logo: 'โลโก้', text: 'ข้อความ', frame: 'กรอบ', graphic: 'กราฟิก' };

export function LayersPanel() {
  const { ed } = useEditor();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  if (!ed) return <div className="empty">ยังไม่มีงานที่เปิดอยู่</div>;
  const rows = ed.layerRows();
  const top = rows.filter((r) => r.depth === 0);
  return (
    <div className="layers">
      <div className="layers-toolbar">
        <button className="icon-btn" title="จัดกลุ่ม (Ctrl+G)" onClick={() => ed.group()}>
          ▣
        </button>
        <button className="icon-btn" title="แยกกลุ่ม (Ctrl+Shift+G)" onClick={() => ed.ungroup()}>
          ⧉
        </button>
        <button className="icon-btn" title="ทำสำเนา (Ctrl+D)" onClick={() => void ed.duplicate()}>
          ⧉+
        </button>
        <button className="icon-btn" title="ลบ (Delete)" onClick={() => ed.deleteSelected()}>
          🗑
        </button>
        <span className="spacer" />
        <span className="muted small">{top.length} เลเยอร์</span>
      </div>
      {rows.length === 0 && <div className="empty">ยังไม่มีเลเยอร์ — เพิ่มข้อความ รูปภาพ หรือรูปทรงจากแถบด้านซ้าย</div>}
      <ul>
        {rows.map((r) => {
          const topIndex = top.findIndex((t) => t.id === r.id);
          return (
            <li
              key={r.id}
              className={`layer-row ${r.selected ? 'sel' : ''} ${!r.visible ? 'hidden' : ''} ${over === topIndex && drag ? 'drop' : ''}`}
              style={{ paddingLeft: 8 + r.depth * 16 }}
              draggable={r.depth === 0 && editing !== r.id}
              onDragStart={() => setDrag(r.id)}
              onDragOver={(e) => {
                if (r.depth === 0 && drag) {
                  e.preventDefault();
                  setOver(topIndex);
                }
              }}
              onDragEnd={() => {
                setDrag(null);
                setOver(null);
              }}
              onDrop={() => {
                if (drag && topIndex >= 0) ed.moveLayer(drag, topIndex);
                setDrag(null);
                setOver(null);
              }}
              onClick={(e) => {
                if (r.depth > 0) return;
                if (e.shiftKey || e.ctrlKey || e.metaKey) {
                  const ids = new Set(ed.selectedIds());
                  if (ids.has(r.id)) ids.delete(r.id);
                  else ids.add(r.id);
                  ed.select([...ids]);
                } else ed.select([r.id]);
              }}
              onDoubleClick={() => r.depth === 0 && setEditing(r.id)}
            >
              <span className="layer-icon">{ICON[r.type]}</span>
              {editing === r.id ? (
                <input
                  autoFocus
                  defaultValue={r.name}
                  onBlur={(e) => {
                    ed.renameLayer(r.id, e.target.value.trim() || r.name);
                    setEditing(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setEditing(null);
                    e.stopPropagation();
                  }}
                />
              ) : (
                <span className="layer-name" title={`${r.name} (${ROLE[r.role]})`}>
                  {r.name}
                </span>
              )}
              <span className="layer-role">{ROLE[r.role]}</span>
              {r.depth === 0 && (
                <>
                  <button
                    className="icon-btn tiny"
                    title={r.visible ? 'ซ่อน' : 'แสดง'}
                    onClick={(e) => {
                      e.stopPropagation();
                      ed.toggleVisible(r.id);
                    }}
                  >
                    {r.visible ? '👁' : '—'}
                  </button>
                  <button
                    className="icon-btn tiny"
                    title={r.locked ? 'ปลดล็อก' : 'ล็อก'}
                    onClick={(e) => {
                      e.stopPropagation();
                      ed.toggleLock(r.id);
                    }}
                  >
                    {r.locked ? '🔒' : '🔓'}
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted small pad">ลากเพื่อเรียงลำดับ · ดับเบิลคลิกเพื่อเปลี่ยนชื่อ · Shift/Ctrl+คลิก เพื่อเลือกหลายชิ้น</p>
    </div>
  );
}
