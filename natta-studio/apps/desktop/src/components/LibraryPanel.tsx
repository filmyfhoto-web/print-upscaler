import { useEffect, useState } from 'react';
import type { AssetInfo } from '@natta/shared';
import { useEditor } from '../hooks';
import { api } from '../lib/api';
import { assets } from '../lib/assets';
import { bridge, pickFile } from '../lib/platform';
import { fonts } from '../editor/fonts';
import { useApp, reportError, runBusy } from '../store/app';
import { importImages } from '../commands';
import { Section } from './ui';

type Kind = 'logo' | 'image' | 'font';

export function LibraryPanel() {
  const [kind, setKind] = useState<Kind>('logo');
  return (
    <div className="library">
      <div className="seg">
        <button className={kind === 'logo' ? 'on' : ''} onClick={() => setKind('logo')}>
          โลโก้
        </button>
        <button className={kind === 'image' ? 'on' : ''} onClick={() => setKind('image')}>
          รูปภาพ
        </button>
        <button className={kind === 'font' ? 'on' : ''} onClick={() => setKind('font')}>
          ฟอนต์
        </button>
      </div>
      {kind === 'font' ? <FontLibrary /> : <ImageLibrary kind={kind} />}
    </div>
  );
}

function ImageLibrary({ kind }: { kind: 'logo' | 'image' }) {
  const { ed } = useEditor();
  const user = useApp((s) => s.user);
  const [list, setList] = useState<AssetInfo[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');

  const load = async () => {
    if (!user) return;
    try {
      const items = await api.listAssets(kind === 'image' ? 'image' : 'logo');
      const gen = kind === 'image' ? await api.listAssets('generated').catch(() => []) : [];
      setList([...items, ...gen]);
      setErr('');
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  useEffect(() => {
    void load();
  }, [kind, user]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true;
    (async () => {
      for (const a of list) {
        if (thumbs[a.id]) continue;
        const url = await api.fetchAssetThumb(a.id).catch(() => '');
        if (!alive) return;
        setThumbs((t) => ({ ...t, [a.id]: url }));
      }
    })();
    return () => {
      alive = false;
    };
  }, [list]); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async () => {
    const files = await pickFile('image/png,image/jpeg,image/webp' + (kind === 'logo' ? ',image/svg+xml' : ''), true);
    if (!files.length) return;
    if (!user) {
      // ออฟไลน์: วางลงงานเลย (เก็บในไฟล์งาน .natta)
      await importImages(files, kind === 'logo' ? 'logo' : 'photo');
      return;
    }
    await runBusy('กำลังอัปโหลดเข้าคลัง…', async () => {
      for (const f of files) await api.uploadAsset(f, kind);
      await load();
      useApp.getState().toast('success', `อัปโหลด ${files.length} ไฟล์เข้าคลังแล้ว`);
    });
  };

  const place = async (a: AssetInfo) => {
    if (!ed) return useApp.getState().toast('warning', 'กรุณาสร้างหรือเปิดงานก่อน');
    try {
      const s = await assets.load(a.id);
      s.name = a.name;
      await ed.addImage(s, kind === 'logo' ? 'logo' : 'photo');
    } catch (e) {
      reportError(e);
    }
  };

  const remove = async (a: AssetInfo) => {
    if (!confirm(`ลบ "${a.name}" ออกจากคลัง? (งานเดิมที่ใช้ไฟล์นี้ยังเปิดได้)`)) return;
    try {
      await api.deleteAsset(a.id);
      await load();
    } catch (e) {
      reportError(e);
    }
  };

  const shown = list.filter((a) => !q || a.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <div className="row">
        <input type="search" placeholder="ค้นหา" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn small primary" onClick={() => void upload()}>
          + อัปโหลด
        </button>
      </div>
      {!user && <p className="muted small">ยังไม่ได้เข้าสู่ระบบ: ไฟล์ที่เลือกจะวางลงงานโดยตรง (คลังกลางของร้านต้องเข้าสู่ระบบ)</p>}
      {err && <div className="warn">{err}</div>}
      <div className="asset-grid">
        {shown.map((a) => (
          <div className="asset" key={a.id} title={`${a.name}\n${a.width ?? '?'}×${a.height ?? '?'} px`} onDoubleClick={() => void place(a)}>
            {thumbs[a.id] ? <img src={thumbs[a.id]} alt={a.name} /> : <div className="noprev">…</div>}
            <div className="asset-name">{a.name}</div>
            <div className="asset-actions">
              <button className="btn tiny" onClick={() => void place(a)}>
                วาง
              </button>
              <button className="btn tiny" onClick={() => void remove(a)}>
                ลบ
              </button>
            </div>
          </div>
        ))}
      </div>
      {user && shown.length === 0 && <div className="empty">คลังว่าง</div>}
    </div>
  );
}

function FontLibrary() {
  const user = useApp((s) => s.user);
  const [families, setFamilies] = useState(fonts.families());
  const [server, setServer] = useState<AssetInfo[]>([]);
  const [sample, setSample] = useState('นัฐภรณ์ ยินดีต้อนรับ ๑๒๓ กิ่ง ญี่ ฎีกา ฐาน');
  useEffect(() => fonts.onChange(() => setFamilies(fonts.families())) as () => void, []);
  const loadServer = () => (user ? api.listAssets('font').then(setServer).catch(() => setServer([])) : Promise.resolve());
  useEffect(() => {
    void loadServer();
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async () => {
    const files = await pickFile('.ttf,.otf,font/ttf,font/otf', true);
    if (!files.length) return;
    await runBusy('กำลังตรวจสอบและติดตั้งฟอนต์…', async () => {
      for (const f of files) {
        const data = await f.arrayBuffer();
        if (user) {
          // เซิร์ฟเวอร์ตรวจไฟล์ ชื่อฟอนต์ และสิทธิ์การฝัง (fsType) ก่อนรับเข้าคลัง
          const info = await api.uploadAsset(f, 'font');
          const meta = await api.getAsset(info.id);
          await fonts.addCustom(info.fontFamily ?? f.name.replace(/\.(ttf|otf)$/i, ''), data, meta.fontWeight ?? 400, meta.fontStyle === 'italic' ? 'italic' : 'normal', info.mime);
          if (info.fontWarning) useApp.getState().toast('warning', info.fontWarning);
          useApp.getState().toast('success', `ติดตั้งฟอนต์ ${info.fontFamily} แล้ว`);
        } else if (bridge) {
          const meta = await bridge.parseFont(data);
          await fonts.addCustom(meta.family, data, meta.weight, meta.italic ? 'italic' : 'normal', meta.mime);
          if (!meta.thai) useApp.getState().toast('warning', `ฟอนต์ ${meta.family} อาจไม่รองรับภาษาไทย`);
          useApp.getState().toast('success', `ติดตั้งฟอนต์ ${meta.family} ในงานนี้แล้ว (ฝังไปกับไฟล์ .natta)`);
        } else {
          const family = f.name.replace(/\.(ttf|otf)$/i, '').replace(/[-_](Regular|Bold|Medium|Light|SemiBold|ExtraBold)$/i, '');
          await fonts.addCustom(family, data, /bold/i.test(f.name) ? 700 : 400);
          useApp.getState().toast('success', `ติดตั้งฟอนต์ ${family} แล้ว`);
        }
      }
      await loadServer();
    });
  };

  const install = async (a: AssetInfo) => {
    await runBusy('กำลังโหลดฟอนต์…', async () => {
      const meta = await api.getAsset(a.id);
      const blob = await api.fetchAssetBlob(a.id);
      await fonts.addCustom(a.fontFamily ?? a.name, await blob.arrayBuffer(), meta.fontWeight ?? 400, meta.fontStyle === 'italic' ? 'italic' : 'normal', a.mime);
    });
  };

  return (
    <div>
      <div className="row">
        <input type="text" value={sample} onChange={(e) => setSample(e.target.value)} lang="th" />
        <button className="btn small primary" onClick={() => void upload()}>
          + อัปโหลดฟอนต์
        </button>
      </div>
      <p className="muted small">รองรับ TTF/OTF ที่มีสิทธิ์ใช้งาน · ฟอนต์ที่ห้ามฝัง (Restricted License) จะถูกปฏิเสธ</p>
      <Section title={`ฟอนต์ในเครื่อง (${families.length})`}>
        <ul className="font-list">
          {families.map((f) => (
            <li key={f}>
              <span className="font-name">
                {f} {fonts.isBundled(f) ? <span className="tag">มากับโปรแกรม (OFL)</span> : <span className="tag blue">อัปโหลด</span>}
              </span>
              <span className="font-sample" style={{ fontFamily: `'${f}'` }}>
                {sample}
              </span>
            </li>
          ))}
        </ul>
      </Section>
      {user && (
        <Section title={`คลังฟอนต์ของร้าน (${server.length})`}>
          <ul className="font-list">
            {server.map((a) => (
              <li key={a.id}>
                <span className="font-name">{a.fontFamily ?? a.name}</span>
                {fonts.has(a.fontFamily ?? '') ? (
                  <span className="tag">ติดตั้งแล้ว</span>
                ) : (
                  <button className="btn tiny" onClick={() => void install(a)}>
                    ติดตั้ง
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
