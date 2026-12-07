import { useState } from 'react';
import { SIZE_PRESETS, VINYL_BLEED_MM, VINYL_SAFE_MM, createEmptyDocument, defaultSafeMm, presetMargins, toMm, fromMm, type LengthUnit } from '@natta/shared';
import { Modal, Field, NumberInput } from '../components/ui';
import { useApp } from '../store/app';

const UNITS: Array<[LengthUnit, string]> = [
  ['cm', 'ซม.'],
  ['mm', 'มม.'],
  ['in', 'นิ้ว'],
];

export function NewDocumentDialog() {
  const close = useApp((s) => s.closeDialog);
  const openTab = useApp((s) => s.openTab);
  const [name, setName] = useState('งานใหม่');
  const [unit, setUnit] = useState<LengthUnit>('cm');
  const [wMm, setWMm] = useState(2400);
  const [hMm, setHMm] = useState(1200);
  const [dpi, setDpi] = useState(100);
  const [bleed, setBleed] = useState(VINYL_BLEED_MM);
  const [safe, setSafe] = useState(VINYL_SAFE_MM);
  const [presetId, setPresetId] = useState('v240x120');

  const landscape = wMm >= hMm;
  const pick = (id: string) => {
    const p = SIZE_PRESETS.find((x) => x.id === id);
    setPresetId(id);
    if (!p) return;
    setWMm(p.widthMm);
    setHMm(p.heightMm);
    setDpi(p.defaultDpi);
    const m = presetMargins(p);
    setBleed(m.bleedMm);
    setSafe(m.safeMm);
    setUnit(p.group === 'โปสเตอร์/ภาพ' ? 'in' : p.group === 'นามบัตร/สติ๊กเกอร์' ? 'mm' : 'cm');
  };
  const orient = (land: boolean) => {
    if (land !== landscape) {
      setWMm(hMm);
      setHMm(wMm);
    }
  };
  const px = { w: Math.round((wMm / 25.4) * dpi), h: Math.round((hMm / 25.4) * dpi) };
  const groups = [...new Set(SIZE_PRESETS.map((p) => p.group))];
  const create = () => {
    openTab(createEmptyDocument(name.trim() || 'งานใหม่', wMm, hMm, dpi, bleed, safe));
    close();
  };

  return (
    <Modal
      title="สร้างงานใหม่"
      onClose={close}
      width={720}
      footer={
        <>
          <span className="muted small">
            ไฟล์ส่งออก {px.w.toLocaleString()} × {px.h.toLocaleString()} px ที่ {dpi} DPI {px.w * px.h > 268e6 ? '(งานใหญ่ — ส่งออกแบบแบ่งชิ้นอัตโนมัติ)' : ''}
          </span>
          <span className="spacer" />
          <button className="btn" onClick={close}>
            ยกเลิก
          </button>
          <button className="btn primary" onClick={create}>
            สร้างงาน
          </button>
        </>
      }
    >
      <div className="new-doc">
        <div className="preset-list">
          {groups.map((g) => (
            <div key={g}>
              <h4>{g}</h4>
              {SIZE_PRESETS.filter((p) => p.group === g).map((p) => (
                <button key={p.id} className={`preset ${presetId === p.id ? 'on' : ''}`} onClick={() => pick(p.id)}>
                  <span>{p.label}</span>
                  <span className="muted small">{p.defaultDpi} DPI</span>
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="new-doc-form">
          <Field label="ชื่องาน">
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          <Field label="หน่วย" inline>
            <div className="seg">
              {UNITS.map(([u, l]) => (
                <button key={u} className={unit === u ? 'on' : ''} onClick={() => setUnit(u)}>
                  {l}
                </button>
              ))}
            </div>
          </Field>
          <div className="grid2">
            <Field label="กว้าง" inline>
              <NumberInput value={fromMm(wMm, unit)} min={0.1} digits={unit === 'in' ? 2 : 1} onChange={(v) => (setWMm(toMm(v, unit)), setPresetId('custom'), setSafe(defaultSafeMm(toMm(v, unit), hMm)))} suffix={UNITS.find((u) => u[0] === unit)![1]} />
            </Field>
            <Field label="สูง" inline>
              <NumberInput value={fromMm(hMm, unit)} min={0.1} digits={unit === 'in' ? 2 : 1} onChange={(v) => (setHMm(toMm(v, unit)), setPresetId('custom'), setSafe(defaultSafeMm(wMm, toMm(v, unit))))} suffix={UNITS.find((u) => u[0] === unit)![1]} />
            </Field>
          </div>
          <Field label="แนวงาน" inline>
            <div className="seg">
              <button className={!landscape ? 'on' : ''} onClick={() => orient(false)}>
                ▯ แนวตั้ง
              </button>
              <button className={landscape ? 'on' : ''} onClick={() => orient(true)}>
                ▭ แนวนอน
              </button>
            </div>
          </Field>
          <div className="grid2">
            <Field label="ความละเอียด (DPI)" inline>
              <select value={dpi} onChange={(e) => setDpi(Number(e.target.value))}>
                {[72, 100, 120, 150, 200, 240, 300].map((d) => (
                  <option key={d} value={d}>
                    {d} DPI
                  </option>
                ))}
              </select>
            </Field>
            <Field label="ระยะตัดตก (มม.)" inline>
              <NumberInput value={bleed} min={0} max={100} onChange={setBleed} />
            </Field>
          </div>
          <div className="grid2">
            <Field label="ระยะปลอดภัย (มม.)" inline>
              <NumberInput value={safe} min={0} max={200} onChange={setSafe} />
            </Field>
            <span className="muted small" style={{ alignSelf: 'center' }}>
              ตัดตก {bleed / 10} ซม. · เว้นขอบ {safe / 10} ซม. (ข้อความ/โลโก้ควรอยู่ด้านใน)
            </span>
          </div>
          <p className="muted small">ไวนิลตั้งค่าตัดตก 3 ซม. / เว้นขอบ 6 ซม. ให้อัตโนมัติ (เผื่อพับขอบ-เจาะตาไก่) · แนะนำ: ไวนิลขนาดใหญ่ดูไกล 72–100 DPI · โปสเตอร์ 150 DPI · งานพิมพ์ระยะใกล้/นามบัตร 300 DPI</p>
          <div className="orient-preview">
            <div style={{ aspectRatio: `${wMm} / ${hMm}` }} />
          </div>
        </div>
      </div>
    </Modal>
  );
}
