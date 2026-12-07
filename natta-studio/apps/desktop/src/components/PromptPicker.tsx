import { useEffect, useState } from "react";
import {
  promptsFor,
  type PromptPreset,
  type PromptTarget,
} from "@natta/shared";

/** คลังพร้อมท์: พร้อมท์สำเร็จรูป + พร้อมท์ที่ร้านบันทึกเอง (เก็บในเครื่องนี้เท่านั้น ไม่ส่งไปไหน) */
const LS_KEY = "natta.prompts.v1";
const EVT = "natta-prompts-changed";

function loadCustom(): PromptPreset[] {
  try {
    const v = JSON.parse(localStorage.getItem(LS_KEY) ?? "[]") as unknown;
    return Array.isArray(v)
      ? (v as PromptPreset[]).filter(
          (p) => p && typeof p.text === "string" && typeof p.label === "string",
        )
      : [];
  } catch {
    return [];
  }
}

function saveCustom(list: PromptPreset[]) {
  localStorage.setItem(LS_KEY, JSON.stringify(list));
  window.dispatchEvent(new Event(EVT));
}

export function PromptPicker({
  target,
  value,
  onPick,
}: {
  target: PromptTarget;
  value: string;
  onPick: (text: string) => void;
}) {
  const [custom, setCustom] = useState<PromptPreset[]>(loadCustom);
  const [selected, setSelected] = useState("");
  useEffect(() => {
    const on = () => setCustom(loadCustom());
    window.addEventListener(EVT, on);
    return () => window.removeEventListener(EVT, on);
  }, []);
  const list = promptsFor(target, custom);
  const groups = [...new Set(list.map((p) => p.group))];
  const picked = list.find((p) => p.id === selected);
  const isMine = !!picked && custom.some((p) => p.id === picked.id);

  const save = () => {
    const text = value.trim();
    if (!text) return;
    const label = window.prompt("ตั้งชื่อพร้อมท์นี้", text.slice(0, 30));
    if (!label?.trim()) return;
    const p: PromptPreset = {
      id: `my-${Date.now().toString(36)}`,
      target,
      group: "ของร้าน (บันทึกไว้)",
      label: label.trim(),
      text,
    };
    saveCustom([p, ...custom]);
    setSelected(p.id);
  };
  const remove = () => {
    if (!picked || !isMine || !window.confirm(`ลบพร้อมท์ "${picked.label}" ?`))
      return;
    saveCustom(custom.filter((p) => p.id !== picked.id));
    setSelected("");
  };

  return (
    <div className="prompt-picker">
      <select
        aria-label="คลังพร้อมท์"
        value={selected}
        onChange={(e) => {
          setSelected(e.target.value);
          const p = list.find((x) => x.id === e.target.value);
          if (p) onPick(p.text);
        }}
      >
        <option value="">💬 เลือกจากคลังพร้อมท์…</option>
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {list
              .filter((p) => p.group === g)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      <button
        className="btn small"
        type="button"
        disabled={!value.trim()}
        onClick={save}
        title="บันทึกข้อความในช่องนี้ไว้ใช้ซ้ำ (เก็บในเครื่องนี้)"
      >
        บันทึก
      </button>
      {isMine && (
        <button className="btn small" type="button" onClick={remove}>
          ลบ
        </button>
      )}
    </div>
  );
}
