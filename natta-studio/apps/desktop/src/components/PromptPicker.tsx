import { useState } from 'react';
import { promptsFor, type PromptTarget } from '@natta/shared';
import { PromptLibraryModal, useCustomPrompts, type UsedPrompt } from './PromptLibrary';

/** ปุ่มเปิดคลังพร้อมท์เหนือช่องคำสั่ง — เลือกแล้วเติมช่องให้ (พร้อมข้อความลูกค้าที่กรอก) */
export function PromptPicker(props: { target: PromptTarget; value: string; onUse: (p: UsedPrompt) => void }) {
  const [open, setOpen] = useState(false);
  const custom = useCustomPrompts();
  const n = promptsFor(props.target, custom).length;
  return (
    <div className="prompt-picker">
      <button className="btn small" type="button" onClick={() => setOpen(true)} title="เลือกพร้อมท์สำเร็จรูป หรือบันทึกข้อความในช่องนี้เป็นพร้อมท์ของร้าน">
        📚 คลังพร้อมท์ ({n})
      </button>
      {open && <PromptLibraryModal target={props.target} currentText={props.value} onClose={() => setOpen(false)} onUse={props.onUse} />}
    </div>
  );
}
