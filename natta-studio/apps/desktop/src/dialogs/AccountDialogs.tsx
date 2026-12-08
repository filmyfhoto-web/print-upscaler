import { useEffect, useState, type KeyboardEvent } from 'react';
import { outdatedServerMessage, serverApiLevel, type PublicUser } from '@natta/shared';
import { Modal, Field } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { api } from '../lib/api';
import { saveToCloud } from '../commands';
import { loginHints } from '../lib/login-hints';

export function LoginDialog() {
  const { closeDialog, setUser, openDialog, dialogProps } = useApp();
  const [server, setServer] = useState(api.baseUrl);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [caps, setCaps] = useState(false);
  const hints = loginHints(username, password, caps);
  const trackCaps = (e: KeyboardEvent) => setCaps(e.getModifierState?.('CapsLock') ?? false);

  const submit = async () => {
    setBusy(true);
    setErr('');
    try {
      api.setBaseUrl(server);
      const r = await api.login(username.trim(), password);
      setUser(r.user);
      useApp.getState().toast('success', `ยินดีต้อนรับ ${r.user.displayName}`);
      const then = dialogProps.then as string | undefined;
      closeDialog();
      if (then === 'projects') openDialog('projects');
      if (then === 'saveCloud') void saveToCloud();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="เข้าสู่ระบบ NATTA AI DESIGN STUDIO"
      onClose={closeDialog}
      width={440}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={closeDialog}>
            ทำงานแบบออฟไลน์
          </button>
          <button className="btn primary" disabled={busy || !username || !password} onClick={() => void submit()}>
            {busy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="ชื่อผู้ใช้">
          <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} onKeyDown={trackCaps} autoFocus autoComplete="username" />
        </Field>
        <Field label="รหัสผ่าน">
          <div className="row tight" style={{ gap: 6 }}>
            <input
              type={showPw ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={trackCaps}
              onKeyUp={trackCaps}
              autoComplete="current-password"
              style={{ flex: 1 }}
            />
            <button type="button" className="btn" onClick={() => setShowPw((v) => !v)} title="แสดง/ซ่อนรหัสผ่านเพื่อตรวจว่าพิมพ์ถูก">
              {showPw ? 'ซ่อน' : 'แสดง'}
            </button>
          </div>
        </Field>
        {hints.map((h) => (
          <div key={h} className="warn small">
            {h}
          </div>
        ))}
        <Field label="ที่อยู่เซิร์ฟเวอร์" hint="เช่น https://natta-studio-api.onrender.com หรือ http://localhost:8787">
          <input type="url" value={server} onChange={(e) => setServer(e.target.value)} />
        </Field>
        {err && <div className="warn">{err}</div>}
        <button type="submit" hidden />
      </form>
      <p className="muted small">ไม่เข้าสู่ระบบก็ใช้งานออกแบบ บันทึกไฟล์ และส่งออกได้ตามปกติ — AI, คลังกลาง และงานบนเซิร์ฟเวอร์ต้องเข้าสู่ระบบ</p>
    </Modal>
  );
}

export function SettingsDialog() {
  const { closeDialog, user, setUser } = useApp();
  const [server, setServer] = useState(api.baseUrl);
  const [health, setHealth] = useState('');
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');

  const test = async () => {
    api.setBaseUrl(server);
    try {
      const h = await api.health();
      const old = outdatedServerMessage(h);
      const tag = `API ระดับ ${serverApiLevel(h)}${h.commit ? ` · commit ${h.commit}` : ''}`;
      setHealth(old ? `⚠ เชื่อมต่อได้ (${tag}) — ${old}` : `✓ เชื่อมต่อได้ (${tag} · ตรงกับหน้าจอนี้)`);
    } catch (e) {
      setHealth(`✗ ${(e as Error).message}`);
    }
  };

  const changePw = async () => {
    try {
      await api.changePassword(cur, next);
      useApp.getState().toast('success', 'เปลี่ยนรหัสผ่านแล้ว');
      setCur('');
      setNext('');
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <Modal title="บัญชีและการตั้งค่า" onClose={closeDialog} width={520}>
      <h3>เซิร์ฟเวอร์</h3>
      <div className="row">
        <input type="url" value={server} onChange={(e) => setServer(e.target.value)} style={{ flex: 1 }} />
        <button className="btn" onClick={() => void test()}>
          ทดสอบ/บันทึก
        </button>
      </div>
      {health && <div className="small">{health}</div>}
      {user ? (
        <>
          <h3>บัญชี</h3>
          <p>
            {user.displayName} ({user.username}) · {user.role === 'admin' ? 'ผู้ดูแลระบบ' : 'พนักงาน'}
          </p>
          <div className="grid2">
            <Field label="รหัสผ่านเดิม">
              <input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" />
            </Field>
            <Field label="รหัสผ่านใหม่ (8 ตัวขึ้นไป)">
              <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
            </Field>
          </div>
          <div className="row">
            <button className="btn" disabled={!cur || next.length < 8} onClick={() => void changePw()}>
              เปลี่ยนรหัสผ่าน
            </button>
            <span className="spacer" />
            <button
              className="btn"
              onClick={() => {
                api.setToken('');
                setUser(null);
                closeDialog();
              }}
            >
              ออกจากระบบ
            </button>
          </div>
        </>
      ) : (
        <button className="btn primary" onClick={() => useApp.getState().openDialog('login')}>
          เข้าสู่ระบบ
        </button>
      )}
    </Modal>
  );
}

export function UsersDialog() {
  const { closeDialog, user: me } = useApp();
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [form, setForm] = useState({ username: '', displayName: '', password: '', role: 'employee' as 'admin' | 'employee' });
  const load = () => api.listUsers().then((r) => setUsers(r.users)).catch(reportError);
  useEffect(() => {
    void load();
  }, []);

  const create = async () => {
    try {
      await api.createUser(form);
      setForm({ username: '', displayName: '', password: '', role: 'employee' });
      useApp.getState().toast('success', 'เพิ่มผู้ใช้แล้ว');
      await load();
    } catch (e) {
      reportError(e);
    }
  };

  const patch = async (u: PublicUser, p: Parameters<typeof api.updateUser>[1]) => {
    try {
      await api.updateUser(u.id, p);
      await load();
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <Modal title="จัดการผู้ใช้ (ผู้ดูแลระบบ)" onClose={closeDialog} width={760}>
      <table className="users">
        <thead>
          <tr>
            <th>ชื่อผู้ใช้</th>
            <th>ชื่อที่แสดง</th>
            <th>สิทธิ์</th>
            <th>สถานะ</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} className={u.active ? '' : 'inactive'}>
              <td className="mono">{u.username}</td>
              <td>{u.displayName}</td>
              <td>
                <select value={u.role} disabled={u.id === me?.id} onChange={(e) => void patch(u, { role: e.target.value as 'admin' | 'employee' })}>
                  <option value="employee">พนักงาน</option>
                  <option value="admin">ผู้ดูแลระบบ</option>
                </select>
              </td>
              <td>{u.active ? 'ใช้งาน' : 'ปิดใช้งาน'}</td>
              <td className="actions">
                <button className="btn tiny" disabled={u.id === me?.id} onClick={() => void patch(u, { active: !u.active })}>
                  {u.active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}
                </button>
                <button
                  className="btn tiny"
                  onClick={() => {
                    const pw = prompt(`ตั้งรหัสผ่านใหม่ให้ ${u.username} (8 ตัวขึ้นไป)`);
                    if (pw) void patch(u, { password: pw });
                  }}
                >
                  ตั้งรหัสผ่าน
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>เพิ่มผู้ใช้</h3>
      <div className="grid4">
        <input placeholder="ชื่อผู้ใช้ (a-z, 0-9)" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
        <input placeholder="ชื่อที่แสดง" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
        <input type="password" placeholder="รหัสผ่าน (8+)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" />
        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as 'admin' | 'employee' })}>
          <option value="employee">พนักงาน</option>
          <option value="admin">ผู้ดูแลระบบ</option>
        </select>
      </div>
      <button className="btn primary" disabled={!form.username || !form.displayName || form.password.length < 8} onClick={() => void create()}>
        เพิ่มผู้ใช้
      </button>
    </Modal>
  );
}
