import { useEditor } from '../hooks';
import type { Tool } from '../editor/EditorController';
import { importImages } from '../commands';
import { useApp } from '../store/app';

const TOOLS: Array<{ id: Tool; icon: string; label: string; key: string }> = [
  { id: 'select', icon: '➤', label: 'เลือก/ย้าย', key: 'V' },
  { id: 'hand', icon: '✋', label: 'เลื่อนมุมมอง (กด Space ค้าง)', key: 'H' },
  { id: 'text', icon: 'T', label: 'ข้อความ', key: 'T' },
  { id: 'rect', icon: '▭', label: 'สี่เหลี่ยม', key: 'R' },
  { id: 'ellipse', icon: '◯', label: 'วงกลม/วงรี', key: 'E' },
  { id: 'triangle', icon: '△', label: 'สามเหลี่ยม', key: 'Y' },
  { id: 'line', icon: '╱', label: 'เส้น', key: 'L' },
];

export function LeftToolbar() {
  const { ed } = useEditor();
  const disabled = !ed;
  return (
    <aside className="left-toolbar">
      {TOOLS.map((t) => (
        <button key={t.id} className={`tool ${ed?.tool === t.id ? 'on' : ''}`} disabled={disabled} title={`${t.label} (${t.key})`} onClick={() => ed?.setTool(t.id)}>
          <span className="ico">{t.icon}</span>
          <span className="lbl">{t.label.split(' ')[0]}</span>
        </button>
      ))}
      <hr />
      <button className="tool" disabled={disabled} title="นำเข้ารูปภาพ (ลากไฟล์มาวางบนแคนวาสได้)" onClick={() => void importImages()}>
        <span className="ico">🖼</span>
        <span className="lbl">รูปภาพ</span>
      </button>
      <button className="tool" disabled={disabled} title="นำเข้าโลโก้" onClick={() => void importImages(undefined, 'logo')}>
        <span className="ico">◈</span>
        <span className="lbl">โลโก้</span>
      </button>
      <button
        className="tool"
        disabled={disabled}
        title="ครอปภาพที่เลือก"
        onClick={() => {
          const err = ed?.startCrop();
          if (err) useApp.getState().toast('warning', err);
        }}
      >
        <span className="ico">✂</span>
        <span className="lbl">ครอป</span>
      </button>
      <hr />
      <button className="tool" disabled={disabled} title="AI ออกแบบ" onClick={() => useApp.getState().setRightPanel('ai')}>
        <span className="ico">✨</span>
        <span className="lbl">AI</span>
      </button>
    </aside>
  );
}
