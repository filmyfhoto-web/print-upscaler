import { useEffect, useMemo, useState } from 'react';
import {
  PROMPT_PRESETS,
  PROMPT_TARGETS,
  applyPrompt,
  exportPromptsFile,
  mergeCustomPrompts,
  parsePromptsFile,
  promptsFor,
  searchPrompts,
  type PromptPreset,
  type PromptTarget,
} from '@natta/shared';
import { Modal } from './ui';
import { useApp, reportError } from '../store/app';
import * as cmd from '../commands';
import { bridge, downloadBlob, pickFile } from '../lib/platform';
import { loadCustomPrompts, newPromptId, onCustomPromptsChange, removeCustomPrompt, saveCustomPrompts, upsertCustomPrompt } from '../lib/prompts';

export interface UsedPrompt {
  target: PromptTarget;
  label: string;
  text: string;
  /** ข้อความที่ลูกค้ากรอก → ใส่ใน "ข้อความที่ต้องมีบนป้าย" */
  required: string[];
}

const MINE = '__mine';
const ALL = '__all';
const MULTILINE = /รายการ|เมนู|กำหนดการ|มหรสพ|บริการ|จุดเด่น|รายละเอียด|ชื่อนักเรียน|สินค้าหลัก/;

export function useCustomPrompts(): PromptPreset[] {
  const [list, setList] = useState<PromptPreset[]>(loadCustomPrompts);
  useEffect(() => onCustomPromptsChange(() => setList(loadCustomPrompts())), []);
  return list;
}

interface Draft {
  id: string | null;
  target: PromptTarget;
  group: string;
  label: string;
  text: string;
  fields: string;
}

/**
 * คลังพร้อมท์: เลือกหมวด/ค้นหา → ดูเนื้อความเต็ม → กรอกข้อความลูกค้า → ใช้
 * target = ล็อกประเภท (เปิดจากช่องคำสั่งช่องใดช่องหนึ่ง); ไม่ระบุ = มีแท็บให้เลือก
 */
export function PromptLibrary(props: { target?: PromptTarget; currentText?: string; useLabel?: string; onUse: (p: UsedPrompt) => void }) {
  const toast = useApp((s) => s.toast);
  const custom = useCustomPrompts();
  const [target, setTarget] = useState<PromptTarget>(props.target ?? 'layout');
  const [group, setGroup] = useState(ALL);
  const [query, setQuery] = useState('');
  const [selId, setSelId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);

  const all = useMemo(() => promptsFor(target, custom), [target, custom]);
  const mineIds = useMemo(() => new Set(custom.map((p) => p.id)), [custom]);
  const groups = useMemo(() => [...new Set(PROMPT_PRESETS.filter((p) => p.target === target).map((p) => p.group))], [target]);
  const inGroup = group === ALL ? all : group === MINE ? all.filter((p) => mineIds.has(p.id)) : all.filter((p) => p.group === group && !mineIds.has(p.id));
  const shown = searchPrompts(inGroup, query);
  const sel = all.find((p) => p.id === selId) ?? null;
  const isMine = !!sel && mineIds.has(sel.id);
  const countMine = all.filter((p) => mineIds.has(p.id)).length;

  const select = (p: PromptPreset) => {
    setSelId(p.id);
    setText(p.text);
    setValues({});
    setDraft(null);
    setConfirmDel(false);
  };
  useEffect(() => {
    setGroup(ALL);
    setSelId(null);
    setDraft(null);
  }, [target]);

  const use = () => {
    if (!sel || !text.trim()) return;
    const r = applyPrompt({ text, fields: sel.fields }, values);
    props.onUse({ target: sel.target, label: sel.label, text: r.text, required: r.required });
  };
  const copy = async () => {
    if (!sel) return;
    const r = applyPrompt({ text, fields: sel.fields }, values);
    const out = r.required.length ? `${r.text}\n\nข้อความที่ต้องมีบนป้าย (ตามนี้ทุกตัวอักษร):\n${r.required.join('\n')}` : r.text;
    try {
      await navigator.clipboard.writeText(out);
      toast('success', 'คัดลอกพร้อมท์แล้ว');
    } catch {
      toast('error', 'คัดลอกไม่ได้ — เลือกข้อความแล้วกด Ctrl+C แทน');
    }
  };

  const startNew = (from?: { text: string; fields?: string[]; label?: string }) =>
    setDraft({ id: null, target, group: 'ของร้าน', label: from?.label ?? '', text: from?.text ?? props.currentText ?? '', fields: (from?.fields ?? []).join('\n') });
  const startEdit = () => sel && setDraft({ id: sel.id, target: sel.target, group: sel.group, label: sel.label, text: sel.text, fields: (sel.fields ?? []).join('\n') });
  const saveDraft = () => {
    if (!draft) return;
    const label = draft.label.trim();
    const body = draft.text.trim();
    if (!label || !body) return toast('warning', 'กรอกชื่อและเนื้อความพร้อมท์ก่อน');
    const fields = [...new Set(draft.fields.split(/\r?\n|,/).map((f) => f.trim()).filter(Boolean))].slice(0, 10);
    const p: PromptPreset = { id: draft.id ?? newPromptId(), target: draft.target, group: draft.group.trim().slice(0, 40) || 'ของร้าน', label: label.slice(0, 60), text: body.slice(0, 1000), ...(fields.length ? { fields } : {}) };
    if (!upsertCustomPrompt(p)) return toast('error', 'คลังพร้อมท์ของร้านเต็มแล้ว (สูงสุด 200) — ลบอันที่ไม่ใช้ก่อน');
    toast('success', draft.id ? 'แก้พร้อมท์แล้ว' : 'บันทึกพร้อมท์ของร้านแล้ว');
    setDraft(null);
    if (p.target !== target) setTarget(p.target);
    setGroup(MINE);
    setSelId(p.id);
    setText(p.text);
    setValues({});
  };
  const remove = () => {
    if (!sel || !isMine) return;
    if (!confirmDel) return setConfirmDel(true);
    removeCustomPrompt(sel.id);
    setSelId(null);
    setConfirmDel(false);
    toast('info', `ลบพร้อมท์ "${sel.label}" แล้ว`);
  };

  const exportFile = async () => {
    const list = loadCustomPrompts();
    if (!list.length) return toast('info', 'ยังไม่มีพร้อมท์ของร้านให้ส่งออก');
    const blob = new Blob([exportPromptsFile(list)], { type: 'application/json' });
    const name = `natta-prompts-${new Date().toISOString().slice(0, 10)}.json`;
    try {
      if (bridge) {
        const p = await bridge.saveFile(await blob.arrayBuffer(), name, 'ไฟล์พร้อมท์', ['json']);
        if (p) toast('success', `ส่งออก ${list.length} พร้อมท์แล้ว`);
      } else {
        downloadBlob(blob, name);
        toast('success', `ส่งออก ${list.length} พร้อมท์แล้ว`);
      }
    } catch (e) {
      reportError(e, 'ส่งออกไม่สำเร็จ');
    }
  };
  const importFile = async () => {
    const [f] = await pickFile('application/json,.json');
    if (!f) return;
    const r = parsePromptsFile(await f.text());
    if (!r.ok) return toast('error', r.error);
    const m = mergeCustomPrompts(loadCustomPrompts(), r.prompts);
    saveCustomPrompts(m.list);
    toast('success', `นำเข้าแล้ว: เพิ่มใหม่ ${m.added} · แทนที่ ${m.replaced}`);
    setGroup(MINE);
  };

  return (
    <div className="plib">
      {!props.target && (
        <div className="plib-tabs" role="tablist">
          {PROMPT_TARGETS.map((t) => (
            <button key={t.id} role="tab" aria-selected={target === t.id} className={target === t.id ? 'on' : ''} onClick={() => setTarget(t.id)}>
              <b>{t.label}</b>
              <small>
                {t.hint} · {promptsFor(t.id, custom).length} แบบ
              </small>
            </button>
          ))}
        </div>
      )}
      <div className="plib-body">
        <nav className="plib-groups" aria-label="หมวดพร้อมท์">
          <button className={group === ALL ? 'on' : ''} onClick={() => setGroup(ALL)}>
            ทั้งหมด <span>{all.length}</span>
          </button>
          <button className={group === MINE ? 'on' : ''} onClick={() => setGroup(MINE)}>
            ⭐ ของร้าน <span>{countMine}</span>
          </button>
          {groups.map((g) => (
            <button key={g} className={group === g ? 'on' : ''} onClick={() => setGroup(g)}>
              {g} <span>{all.filter((p) => p.group === g && !mineIds.has(p.id)).length}</span>
            </button>
          ))}
          <div className="plib-groups-foot">
            <button className="btn small" onClick={() => startNew()}>
              ＋ เพิ่มพร้อมท์ของร้าน
            </button>
            <button className="btn small" onClick={() => void exportFile()} title="ส่งพร้อมท์ของร้านไปเครื่องอื่น">
              ส่งออกไฟล์
            </button>
            <button className="btn small" onClick={() => void importFile()} title="รับพร้อมท์จากเครื่องอื่น">
              นำเข้าไฟล์
            </button>
          </div>
        </nav>

        <div className="plib-list">
          <input type="search" lang="th" placeholder="🔍 ค้นหา เช่น งานบวช, ร้านกาแฟ, ไว้อาลัย" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="ค้นหาพร้อมท์" />
          <div className="plib-cards">
            {shown.map((p) => (
              <button key={p.id} className={`plib-card ${p.id === selId ? 'on' : ''}`} onClick={() => select(p)}>
                <b>
                  {mineIds.has(p.id) && '⭐ '}
                  {p.label}
                </b>
                <small className="plib-group">{p.group}</small>
                <span className="plib-text">{p.text}</span>
                {p.fields?.length ? <small className="plib-fields">กรอก: {p.fields.join(' · ')}</small> : null}
              </button>
            ))}
            {!shown.length && <div className="empty">{group === MINE && !query ? 'ยังไม่มีพร้อมท์ของร้าน — กด "＋ เพิ่มพร้อมท์ของร้าน" หรือเลือกพร้อมท์สำเร็จรูปแล้วกด "บันทึกเป็นของร้าน"' : 'ไม่พบพร้อมท์ที่ตรงกับคำค้น'}</div>}
          </div>
        </div>

        <div className="plib-detail">
          {draft ? (
            <div className="plib-form">
              <h3>{draft.id ? 'แก้พร้อมท์ของร้าน' : 'เพิ่มพร้อมท์ของร้าน'}</h3>
              <label className="field">
                <span className="field-label">ชื่อพร้อมท์</span>
                <input value={draft.label} maxLength={60} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="เช่น ป้ายหน้าร้านลูกค้าประจำ" autoFocus />
              </label>
              <div className="plib-row">
                <label className="field">
                  <span className="field-label">ใช้กับ</span>
                  <select value={draft.target} onChange={(e) => setDraft({ ...draft, target: e.target.value as PromptTarget })}>
                    {PROMPT_TARGETS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">หมวด</span>
                  <input value={draft.group} maxLength={40} onChange={(e) => setDraft({ ...draft, group: e.target.value })} />
                </label>
              </div>
              <label className="field">
                <span className="field-label">เนื้อความ (บอก AI ว่าอยากได้แบบไหน — ไม่ต้องใส่ชื่อ/เบอร์ลูกค้า)</span>
                <textarea rows={6} lang="th" maxLength={1000} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
              </label>
              <label className="field">
                <span className="field-label">ช่องที่ต้องกรอกตอนใช้ (บรรทัดละช่อง ไม่บังคับ)</span>
                <textarea rows={3} lang="th" value={draft.fields} onChange={(e) => setDraft({ ...draft, fields: e.target.value })} placeholder={'ชื่อร้าน\nเบอร์โทร'} />
              </label>
              <div className="plib-actions">
                <button className="btn primary" onClick={saveDraft}>
                  บันทึก
                </button>
                <button className="btn" onClick={() => setDraft(null)}>
                  ยกเลิก
                </button>
              </div>
            </div>
          ) : sel ? (
            <>
              <h3>
                {isMine && '⭐ '}
                {sel.label}
              </h3>
              <small className="plib-group">{isMine ? `ของร้าน · ${sel.group}` : sel.group}</small>
              <label className="field">
                <span className="field-label">เนื้อความ (แก้ก่อนใช้ได้)</span>
                <textarea rows={5} lang="th" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} aria-label="เนื้อความพร้อมท์" />
              </label>
              {sel.fields?.length ? (
                <div className="plib-fill">
                  <p className="muted small">กรอกข้อความลูกค้า — จะใส่บนป้ายตามที่พิมพ์ทุกตัวอักษร (ช่องที่เว้นว่างจะข้าม)</p>
                  {sel.fields.map((f) => (
                    <label key={f} className="field">
                      <span className="field-label">{f}</span>
                      {MULTILINE.test(f) ? (
                        <textarea rows={3} lang="th" value={values[f] ?? ''} onChange={(e) => setValues({ ...values, [f]: e.target.value })} placeholder="บรรทัดละรายการ" />
                      ) : (
                        <input lang="th" value={values[f] ?? ''} onChange={(e) => setValues({ ...values, [f]: e.target.value })} />
                      )}
                    </label>
                  ))}
                </div>
              ) : null}
              <div className="plib-actions">
                <button className="btn primary" disabled={!text.trim()} onClick={use}>
                  {props.useLabel ?? 'ใช้พร้อมท์นี้'}
                </button>
                <button className="btn" onClick={() => void copy()} title="คัดลอกไปวางที่อื่น เช่น ChatGPT">
                  คัดลอก
                </button>
              </div>
              <div className="plib-actions sub">
                {isMine ? (
                  <>
                    <button className="btn small" onClick={startEdit}>
                      แก้ไข
                    </button>
                    <button className={`btn small ${confirmDel ? 'danger' : ''}`} onClick={remove} onBlur={() => setConfirmDel(false)}>
                      {confirmDel ? 'กดอีกครั้งเพื่อยืนยันลบ' : 'ลบ'}
                    </button>
                  </>
                ) : (
                  <button className="btn small" onClick={() => startNew({ text, fields: sel.fields, label: `${sel.label} (ของร้าน)` })}>
                    บันทึกเป็นของร้าน
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="plib-hint">
              <p>
                <b>เลือกพร้อมท์ทางซ้าย</b> เพื่อดูเนื้อความเต็มและกรอกข้อความลูกค้า
              </p>
              <ul className="muted small">
                <li>พร้อมท์สำเร็จรูป {PROMPT_PRESETS.length} แบบ ไม่มีข้อมูลลูกค้า — ชื่อ/เบอร์/วันที่ กรอกในช่องตอนใช้</li>
                <li>ข้อความที่กรอกจะเป็น "ข้อความที่ต้องมีบนป้าย" ระบบรักษาตัวอักษรครบทุกตัว</li>
                <li>พร้อมท์ของร้านเก็บในเครื่องนี้ ส่งให้เครื่องอื่นด้วย "ส่งออกไฟล์" → "นำเข้าไฟล์"</li>
                <li>การสร้างงานด้วย AI ต้องตั้งค่า API Key ที่เซิร์ฟเวอร์ หรือใช้โหมด ChatGPT ในหน้าออกแบบป้าย</li>
              </ul>
              {props.currentText?.trim() ? (
                <button className="btn small" onClick={() => startNew()}>
                  บันทึกข้อความที่พิมพ์ไว้เป็นพร้อมท์ของร้าน
                </button>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** หน้าต่างคลังพร้อมท์แบบซ้อน (เปิดจากช่องคำสั่ง) */
export function PromptLibraryModal(props: { target: PromptTarget; currentText?: string; onClose: () => void; onUse: (p: UsedPrompt) => void }) {
  const t = PROMPT_TARGETS.find((x) => x.id === props.target);
  return (
    <Modal title={`คลังพร้อมท์ — ${t?.label ?? ''}`} onClose={props.onClose} width={1180}>
      <PromptLibrary
        target={props.target}
        currentText={props.currentText}
        onUse={(p) => {
          props.onUse(p);
          props.onClose();
        }}
      />
    </Modal>
  );
}

/** หน้าคลังพร้อมท์จากหน้าแรก: ใช้แล้วพาไปเครื่องมือที่ถูกต้องพร้อมข้อความ */
export function PromptLibraryDialog() {
  const s = useApp();
  const go = (p: UsedPrompt) => {
    if (p.target === 'layout') {
      s.openDialog('aiSign', { text: p.text, required: p.required });
      return;
    }
    s.closeDialog();
    if (!useApp.getState().tabs.length) cmd.quickNew();
    s.seedAi({ target: p.target, text: p.text, required: p.required });
  };
  return (
    <Modal title="คลังพร้อมท์ AI" onClose={s.closeDialog} width={1220}>
      <PromptLibrary useLabel="ใช้พร้อมท์นี้ →" onUse={go} />
    </Modal>
  );
}
