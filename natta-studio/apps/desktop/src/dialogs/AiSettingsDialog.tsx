import { useEffect, useState } from 'react';
import { Modal } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { api, type AiKeyName, type AiSettings } from '../lib/api';

/**
 * ตั้งค่า AI ในโปรแกรม (ผู้ดูแลระบบ)
 * - Key ถูกส่งไปเก็บเข้ารหัสที่เซิร์ฟเวอร์ครั้งเดียว — หน้าจอไม่เคยได้ค่าเต็มกลับมา (เห็นแค่ 4 ตัวท้าย)
 * - ปุ่มทดสอบเรียกผู้ให้บริการจริงด้วยคำขอที่ไม่เสียเครดิต
 */
const PROVIDERS: Array<{ id: AiKeyName; name: string; use: string; prefix: string; url: string; how: string }> = [
  { id: 'openai', name: 'OpenAI', use: 'สร้างภาพป้าย · ลบตัวอักษร · ปรับภาพ · จัดเลย์เอาต์ (Key เดียวใช้ได้ทั้งหมด — แนะนำ)', prefix: 'sk-', url: 'https://platform.openai.com/api-keys', how: 'platform.openai.com → API keys → Create new secret key (ต้องเติมเครดิตในบัญชี — แพ็กเกจ ChatGPT Plus ใช้แทนไม่ได้)' },
  { id: 'gemini', name: 'Google Gemini', use: 'สร้างภาพ/แก้ภาพ (ทางเลือกแทน OpenAI)', prefix: 'AIza', url: 'https://aistudio.google.com/apikey', how: 'aistudio.google.com → Get API key' },
  { id: 'anthropic', name: 'Claude (Anthropic)', use: 'จัดเลย์เอาต์ป้ายอัตโนมัติ (ไม่สร้างภาพ)', prefix: 'sk-ant-', url: 'https://platform.claude.com/settings/keys', how: 'platform.claude.com → API keys' },
];

const SOURCE_LABEL = { app: 'ใส่ไว้ในโปรแกรม', env: 'ตั้งไว้ที่เซิร์ฟเวอร์ (Environment)', none: 'ยังไม่มี Key' } as const;

export function AiSettingsDialog() {
  const { closeDialog, user, toast } = useApp();
  const [st, setSt] = useState<AiSettings | null>(null);
  const [draft, setDraft] = useState<Record<AiKeyName, string>>({ openai: '', gemini: '', anthropic: '' });
  const [show, setShow] = useState<AiKeyName | null>(null);
  const [busy, setBusy] = useState<string>('');
  const [result, setResult] = useState<Partial<Record<AiKeyName, { ok: boolean; message: string }>>>({});
  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    if (isAdmin) api.aiSettings().then(setSt).catch(reportError);
  }, [isAdmin]);

  const run = async (tag: string, fn: () => Promise<void>) => {
    setBusy(tag);
    try {
      await fn();
    } catch (e) {
      reportError(e);
    } finally {
      setBusy('');
    }
  };

  const test = (id: AiKeyName) =>
    run(`test-${id}`, async () => {
      const r = await api.testAiKey(id, draft[id].trim() || undefined);
      setResult((x) => ({ ...x, [id]: r }));
    });

  const save = (id: AiKeyName) =>
    run(`save-${id}`, async () => {
      const r = await api.saveAiSettings({ keys: { [id]: draft[id].trim() } });
      setSt(r);
      setDraft((d) => ({ ...d, [id]: '' }));
      setResult((x) => ({ ...x, [id]: undefined }));
      setShow(null);
      toast('success', `บันทึก Key ของ ${PROVIDERS.find((p) => p.id === id)!.name} แล้ว — เก็บเข้ารหัสที่เซิร์ฟเวอร์ ใช้ได้ทันที`);
    });

  const remove = (id: AiKeyName) =>
    run(`del-${id}`, async () => {
      if (!confirm('ลบ Key นี้ออกจากโปรแกรม? (ถ้ามี Key ใน Environment ของเซิร์ฟเวอร์ จะกลับไปใช้ค่านั้น)')) return;
      setSt(await api.saveAiSettings({ keys: { [id]: null } }));
      setResult((x) => ({ ...x, [id]: undefined }));
    });

  const choose = (field: 'imageProvider' | 'layoutProvider', value: string) =>
    run(field, async () => {
      setSt(await api.saveAiSettings({ [field]: value }));
    });

  if (!isAdmin) {
    return (
      <Modal title="ตั้งค่า AI" onClose={closeDialog} width={520}>
        <p>{user ? 'เฉพาะผู้ดูแลระบบเท่านั้นที่ใส่หรือเปลี่ยน API Key ได้ — ดูสถานะ AI และงบที่ใช้ได้ที่แถบ AI ด้านขวาของหน้าออกแบบ' : 'ต้องเข้าสู่ระบบด้วยบัญชีผู้ดูแลระบบก่อน (มุมขวาบน → เข้าสู่ระบบ)'}</p>
      </Modal>
    );
  }

  return (
    <Modal title="ตั้งค่า AI · เชื่อมต่อ API" onClose={closeDialog} width={760}>
      <div className="ais">
        <div className="ais-status">
          <div className={st?.active.image ? 'on' : 'off'}>
            <b>สร้าง/แก้ภาพด้วย AI</b>
            <span>{st ? (st.active.image ? `เชื่อมต่อแล้ว · ${st.active.image.name} (${st.active.image.model})` : 'ยังไม่เชื่อมต่อ') : 'กำลังโหลด…'}</span>
          </div>
          <div className={st?.active.layout ? 'on' : 'off'}>
            <b>AI จัดเลย์เอาต์</b>
            <span>{st ? (st.active.layout ? `เชื่อมต่อแล้ว · ${st.active.layout.provider} (${st.active.layout.model})` : 'ยังไม่เชื่อมต่อ') : 'กำลังโหลด…'}</span>
          </div>
        </div>

        {PROVIDERS.map((p) => {
          const k = st?.keys[p.id];
          const r = result[p.id];
          const typed = draft[p.id].trim();
          return (
            <section key={p.id} className="ais-card" data-provider={p.id}>
              <div className="ais-card-head">
                <h3>{p.name}</h3>
                <span className={`ais-src ${k?.source ?? 'none'}`}>
                  {k ? SOURCE_LABEL[k.source] : '…'}
                  {k?.hint ? ` · ${k.hint}` : ''}
                  {k?.source === 'env' && k.envName ? ` (${k.envName})` : ''}
                </span>
              </div>
              <p className="muted small">{p.use}</p>
              {k?.unreadable && <p className="warn small">⚠ Key ที่เคยใส่ในโปรแกรมถอดรหัสไม่ได้ (กุญแจเข้ารหัสของเซิร์ฟเวอร์เปลี่ยน) — ใส่ Key ใหม่</p>}
              {k?.source === 'app' && k.envAlsoSet && <p className="muted small">มี Key ใน Environment ด้วย — ใช้ Key ที่ใส่ในโปรแกรมก่อน</p>}
              <div className="ais-row">
                <input
                  type={show === p.id ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={k?.source !== 'none' ? `วาง Key ใหม่เพื่อเปลี่ยน (${p.prefix}…)` : `วาง API Key (${p.prefix}…)`}
                  value={draft[p.id]}
                  aria-label={`${p.name} API Key`}
                  onChange={(e) => setDraft((d) => ({ ...d, [p.id]: e.target.value }))}
                />
                <button className="btn" type="button" title={show === p.id ? 'ซ่อน' : 'แสดง'} disabled={!typed} onClick={() => setShow(show === p.id ? null : p.id)}>
                  {show === p.id ? 'ซ่อน' : 'แสดง'}
                </button>
                <button className="btn" disabled={!!busy || (!typed && k?.source === 'none')} onClick={() => void test(p.id)}>
                  {busy === `test-${p.id}` ? 'กำลังทดสอบ…' : 'ทดสอบการเชื่อมต่อ'}
                </button>
                <button className="btn primary" disabled={!!busy || !typed} onClick={() => void save(p.id)}>
                  {busy === `save-${p.id}` ? 'กำลังบันทึก…' : 'บันทึก'}
                </button>
              </div>
              {r && <p className={`ais-result ${r.ok ? 'ok' : 'err'}`}>{r.ok ? '✓ ' : '✕ '}{r.message}</p>}
              <div className="ais-foot">
                <span className="muted small">
                  ขอ Key: <a href={p.url} target="_blank" rel="noopener noreferrer">{p.how}</a>
                </span>
                {k?.source === 'app' && (
                  <button className="btn tiny danger" disabled={!!busy} onClick={() => void remove(p.id)}>
                    ลบ Key ในโปรแกรม
                  </button>
                )}
              </div>
            </section>
          );
        })}

        <section className="ais-card">
          <h3>ใช้ผู้ให้บริการไหน</h3>
          <div className="ais-choice">
            <label>
              สร้าง/แก้ภาพ
              <select value={st?.choice.imageProvider ?? 'auto'} disabled={!st || !!busy} onChange={(e) => void choose('imageProvider', e.target.value)}>
                <option value="auto">อัตโนมัติ (ตาม Key ที่มี){st ? ` — ตอนนี้: ${st.effective.imageProvider}` : ''}</option>
                <option value="openai">OpenAI</option>
                <option value="gemini">Gemini</option>
                <option value="none">ปิด</option>
              </select>
            </label>
            <label>
              จัดเลย์เอาต์
              <select value={st?.choice.layoutProvider ?? 'auto'} disabled={!st || !!busy} onChange={(e) => void choose('layoutProvider', e.target.value)}>
                <option value="auto">อัตโนมัติ (ตาม Key ที่มี){st ? ` — ตอนนี้: ${st.effective.layoutProvider}` : ''}</option>
                <option value="openai">OpenAI</option>
                <option value="claude">Claude</option>
                <option value="none">ปิด</option>
              </select>
            </label>
          </div>
          {st && (
            <p className="muted small">
              เพดานงบ AI: วันละ ${st.limits.dailyUsd} · เดือนละ ${st.limits.monthlyUsd} · ต่อคนต่อวัน ${st.limits.perUserDailyUsd} (ปรับที่ Environment ของเซิร์ฟเวอร์: AI_DAILY_LIMIT_USD / AI_MONTHLY_LIMIT_USD / AI_PER_USER_DAILY_LIMIT_USD)
            </p>
          )}
        </section>

        <p className="muted small ais-privacy">
          🔒 Key ถูกส่งไปเก็บที่เซิร์ฟเวอร์ของร้านแบบเข้ารหัส (AES-256-GCM) ไม่เก็บในเครื่องนี้และไม่แสดงค่าเต็มอีก · พนักงานใช้ AI ได้โดยไม่เห็น Key · การทดสอบไม่สร้างภาพจึงไม่เสียเครดิต
        </p>
      </div>
    </Modal>
  );
}
