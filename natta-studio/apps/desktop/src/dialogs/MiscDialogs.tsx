import { useState } from 'react';
import { TEMPLATE_CATEGORIES } from '@natta/shared';
import { Modal, Field } from '../components/ui';
import { useApp, activeTab, runBusy } from '../store/app';
import { api } from '../lib/api';
import { assets } from '../lib/assets';
import { remapAssets } from '../lib/project';
import { collectAssetRefs } from '@natta/shared';

export function SaveTemplateDialog() {
  const { closeDialog, user } = useApp();
  const tab = activeTab();
  const [name, setName] = useState(tab?.controller.doc.name ?? '');
  const [category, setCategory] = useState<string>('vinyl');
  const [description, setDescription] = useState('');
  if (!tab) return null;
  const save = () =>
    runBusy('กำลังบันทึกเทมเพลต…', async () => {
      if (!user) {
        useApp.getState().openDialog('login');
        return;
      }
      let doc = tab.controller.getDocument();
      const map = await assets.uploadLocal(collectAssetRefs(doc));
      doc = remapAssets(doc, map);
      // เทมเพลตไม่เก็บข้อมูลลูกค้า
      doc = { ...doc, requiredTexts: [] };
      await api.saveTemplate({ name, category, description, document: doc, thumbnail: tab.controller.thumbnail(480) });
      useApp.getState().toast('success', `บันทึกเทมเพลต "${name}" แล้ว`);
      closeDialog();
    });
  return (
    <Modal
      title="บันทึกเป็นเทมเพลตของร้าน"
      onClose={closeDialog}
      width={480}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={closeDialog}>
            ยกเลิก
          </button>
          <button className="btn primary" disabled={!name.trim()} onClick={() => void save()}>
            บันทึก
          </button>
        </>
      }
    >
      <Field label="ชื่อเทมเพลต">
        <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </Field>
      <Field label="หมวดหมู่">
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {TEMPLATE_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="คำอธิบาย">
        <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <p className="muted small">พนักงานทุกคนในร้านจะเห็นเทมเพลตนี้ · ข้อมูลลูกค้า (ชื่อลูกค้า เลขที่งาน) ไม่ถูกบันทึกลงเทมเพลต</p>
    </Modal>
  );
}

const SHORTCUTS: Array<[string, string]> = [
  ['Ctrl/⌘ + N', 'งานใหม่'],
  ['Ctrl/⌘ + O', 'เปิดไฟล์งาน'],
  ['Ctrl/⌘ + S', 'บันทึก'],
  ['Ctrl/⌘ + Shift + S', 'บันทึกเป็นไฟล์ใหม่'],
  ['Ctrl/⌘ + E', 'ส่งออก'],
  ['Ctrl/⌘ + Z / Shift + Z', 'เลิกทำ / ทำซ้ำ'],
  ['Ctrl/⌘ + C / X / V', 'คัดลอก / ตัด / วาง (วางรูปจากคลิปบอร์ดได้)'],
  ['Ctrl/⌘ + D', 'ทำสำเนา'],
  ['Ctrl/⌘ + A', 'เลือกทั้งหมด'],
  ['Ctrl/⌘ + G / Shift + G', 'จัดกลุ่ม / แยกกลุ่ม'],
  ['Ctrl/⌘ + L', 'ล็อก/ปลดล็อก'],
  ['Ctrl/⌘ + H', 'ซ่อน/แสดง'],
  ['Ctrl/⌘ + ] / [', 'เลื่อนเลเยอร์ขึ้น / ลง (เพิ่ม Shift = บนสุด/ล่างสุด)'],
  ['Delete / Backspace', 'ลบ'],
  ['ลูกศร (Shift = ×10)', 'ขยับทีละ 1 มม.'],
  ['V H T R E Y L', 'เครื่องมือ เลือก มือ ข้อความ สี่เหลี่ยม วงกลม สามเหลี่ยม เส้น'],
  ['Space ค้าง + ลาก', 'เลื่อนมุมมอง'],
  ['Ctrl/⌘ + ล้อเมาส์', 'ซูม'],
  ['Ctrl/⌘ + 0 / 1 / + / -', 'พอดีจอ / 100% / ซูมเข้า / ซูมออก'],
  ["Ctrl/⌘ + ' / ;", 'แสดงกริด / เส้นไกด์'],
  ['ลากจากไม้บรรทัด', 'สร้างเส้นไกด์ (ลากออกนอกงานเพื่อลบ)'],
  ['ดับเบิลคลิกข้อความ', 'แก้ไขข้อความบนแคนวาส'],
  ['Enter / Esc (ขณะครอป)', 'ใช้ / ยกเลิกการครอป'],
];

export function ShortcutsDialog() {
  const close = useApp((s) => s.closeDialog);
  return (
    <Modal title="คีย์ลัด" onClose={close} width={620}>
      <table className="shortcuts">
        <tbody>
          {SHORTCUTS.map(([k, v]) => (
            <tr key={k}>
              <td>
                <kbd>{k}</kbd>
              </td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

export function AboutDialog() {
  const close = useApp((s) => s.closeDialog);
  return (
    <Modal title="เกี่ยวกับโปรแกรม" onClose={close} width={560}>
      <div className="about">
        <div className="logo-mark big">N</div>
        <h2>NATTA AI DESIGN STUDIO</h2>
        <p>โปรแกรมออกแบบงานพิมพ์สำหรับร้านนัฐภรณ์ และ NATTA GROUP · เวอร์ชัน 0.1.0</p>
        <h4>สถานะความสามารถ (ตามจริง)</h4>
        <ul className="small">
          <li>CMYK: แปลงด้วย libvips + LittleCMS (TIFF/JPG/PDF) — ค่าเริ่มต้นเป็นโปรไฟล์ CMYK ทั่วไป ควรใช้ ICC ของโรงพิมพ์</li>
          <li>PDF: เนื้อหาเป็นภาพความละเอียดตาม DPI พร้อม TrimBox/BleedBox — ไม่ใช่ PDF เวกเตอร์</li>
          <li>SVG: ข้อความ/รูปทรงเป็นเวกเตอร์จริง รูปถ่ายฝังเป็นภาพ</li>
          <li>ลบพื้นหลัง: เฉพาะพื้นหลังสีเรียบ (ไม่ใช้ AI แยกวัตถุ)</li>
          <li>ขยายภาพ: แบบคำนวณ Lanczos ไม่สร้างรายละเอียด/ใบหน้าใหม่</li>
        </ul>
        <p className="muted small">ฟอนต์ที่มากับโปรแกรม: Sarabun, Prompt, Kanit, Krub, Mitr, Chakra Petch, Bai Jamjuree, Charm, Pridi, Taviraj — SIL Open Font License</p>
      </div>
    </Modal>
  );
}
