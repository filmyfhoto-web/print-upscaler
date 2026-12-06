import { useEffect, useState } from 'react';
import {
  BACKGROUND_PRESETS,
  FRAME_PRESETS,
  LIBRARY_CATEGORY_LABEL,
  buildFrame,
  createEmptyDocument,
  fillToCss,
  newId,
  type AssetInfo,
  type BackgroundPreset,
  type FramePreset,
  type ImageLayer,
  type LibraryCategory,
} from '@natta/shared';
import { Modal } from '../components/ui';
import { useApp, reportError, runBusy } from '../store/app';
import { useEditor } from '../hooks';
import { api } from '../lib/api';
import { assets } from '../lib/assets';
import { pickFile } from '../lib/platform';
import { renderPreview } from '../editor/export';

type Tab = 'frame' | 'background' | 'outfit';
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'frame', label: 'กรอบรูป' },
  { id: 'background', label: 'ฉากหลัง' },
  { id: 'outfit', label: 'ชุด' },
];

/** ตัวอย่างกรอบ (เรนเดอร์จริงบนกระดาษตัวอย่าง 3:4) */
const frameThumbs = new Map<string, string>();
async function frameThumb(p: FramePreset): Promise<string> {
  const hit = frameThumbs.get(p.id);
  if (hit) return hit;
  const doc = createEmptyDocument('ตัวอย่าง', 90, 120, 72, 0);
  doc.background = { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#DCE3EA' }, { offset: 1, color: '#F4F6F8' }] };
  doc.layers = buildFrame(p, 90, 120);
  const url = await renderPreview(doc, 180);
  frameThumbs.set(p.id, url);
  return url;
}

/** ASSET LIBRARY → คลังกรอบรูป / คลังฉากหลัง / คลังชุด: แบบสำเร็จรูป (เวกเตอร์/สีจริง) + ไฟล์ของร้านในคลังกลาง */
export function LibraryDialog() {
  const close = useApp((s) => s.closeDialog);
  const initial = useApp((s) => s.dialogProps.tab as Tab | undefined);
  const user = useApp((s) => s.user);
  const { ed } = useEditor();
  const [tab, setTab] = useState<Tab>(initial ?? 'frame');
  const [cat, setCat] = useState<LibraryCategory | 'all'>('all');
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [shop, setShop] = useState<AssetInfo[]>([]);
  const [shopThumbs, setShopThumbs] = useState<Record<string, string>>({});
  const [bleed, setBleed] = useState(true);

  useEffect(() => {
    let alive = true;
    void (async () => {
      for (const p of FRAME_PRESETS) {
        const url = await frameThumb(p).catch(() => '');
        if (!alive) return;
        setThumbs((t) => ({ ...t, [p.id]: url }));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const loadShop = async () => {
    if (!user) return setShop([]);
    try {
      setShop(await api.listAssets(tab));
    } catch (e) {
      reportError(e, 'โหลดคลังของร้านไม่สำเร็จ');
    }
  };
  useEffect(() => {
    void loadShop();
  }, [tab, user]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let alive = true;
    void (async () => {
      for (const a of shop) {
        if (shopThumbs[a.id]) continue;
        const url = await api.fetchAssetThumb(a.id).catch(() => '');
        if (!alive) return;
        setShopThumbs((t) => ({ ...t, [a.id]: url }));
      }
    })();
    return () => {
      alive = false;
    };
  }, [shop]); // eslint-disable-line react-hooks/exhaustive-deps

  const needDoc = () => {
    if (ed) return false;
    useApp.getState().toast('warning', 'กรุณาสร้างหรือเปิดงานก่อน แล้วเลือกจากคลังอีกครั้ง');
    return true;
  };
  const doc = ed?.getDocument() ?? null;

  const applyFrame = async (p: FramePreset) => {
    if (needDoc() || !ed || !doc) return;
    await ed.addLayers(buildFrame(p, doc.size.widthMm, doc.size.heightMm, doc.bleedMm, bleed && doc.bleedMm > 0));
    useApp.getState().toast('success', `ใส่${p.label}แล้ว — เปลี่ยนสี/ความหนาได้ที่แถบคุณสมบัติ (ย้อนกลับ Ctrl+Z)`);
  };
  const applyBackground = (p: BackgroundPreset) => {
    if (needDoc() || !ed || !doc) return;
    ed.updateDocumentSettings({ background: p.fill });
    const hasImageBg = doc.layers.some((l) => l.role === 'background' && l.type === 'image' && l.visible);
    useApp.getState().toast(hasImageBg ? 'warning' : 'success', hasImageBg ? 'ตั้งฉากหลังแล้ว แต่ยังมีภาพพื้นหลังทับอยู่ — ซ่อนหรือลบเลเยอร์ "พื้นหลัง" เพื่อให้เห็น' : `ตั้งฉากหลัง "${p.label}" แล้ว`);
  };
  const applyShop = async (a: AssetInfo) => {
    if (needDoc() || !ed || !doc) return;
    try {
      const s = await assets.load(a.id);
      s.name = a.name;
      if (tab === 'background') {
        await ed.setBackgroundImage(s);
        useApp.getState().toast('success', 'ตั้งภาพเป็นพื้นหลังเต็มงานแล้ว (ครอปให้พอดีโดยไม่บิดสัดส่วน)');
      } else if (tab === 'frame') {
        const b = bleed ? doc.bleedMm : 0;
        const W = doc.size.widthMm + 2 * b;
        const H = doc.size.heightMm + 2 * b;
        const layer: ImageLayer = {
          id: newId('frm'),
          name: `กรอบ ${a.name}`,
          role: 'frame',
          type: 'image',
          src: `asset:${s.id}`,
          naturalWidth: s.width,
          naturalHeight: s.height,
          crop: null,
          x: -b,
          y: -b,
          width: W,
          height: H,
          rotation: 0,
          opacity: 1,
          locked: false,
          visible: true,
          flipX: false,
          flipY: false,
          shadow: null,
          preserveOriginal: false,
          cornerRadius: 0,
          mask: 'none',
        };
        await ed.addLayers([layer]);
        const distort = Math.abs(s.width / s.height / (W / H) - 1);
        useApp.getState().toast(distort > 0.05 ? 'warning' : 'success', distort > 0.05 ? `วางกรอบแล้ว แต่สัดส่วนกรอบต่างจากงาน ${Math.round(distort * 100)}% — ภาพถูกยืด` : 'วางกรอบเต็มงานแล้ว');
      } else {
        await ed.addImage(s, 'photo', undefined, false);
      }
    } catch (e) {
      reportError(e);
    }
  };
  const upload = async () => {
    if (!user) return useApp.getState().toast('warning', 'คลังกลางของร้านต้องเข้าสู่ระบบ');
    const files = await pickFile('image/png,image/jpeg,image/webp', true);
    if (!files.length) return;
    await runBusy('กำลังอัปโหลดเข้าคลัง…', async () => {
      for (const f of files) await api.uploadAsset(f, tab);
      await loadShop();
      useApp.getState().toast('success', `อัปโหลด ${files.length} ไฟล์เข้าคลัง${TABS.find((t) => t.id === tab)!.label}แล้ว`);
    });
  };
  const remove = async (a: AssetInfo) => {
    if (!confirm(`ลบ "${a.name}" ออกจากคลัง? (งานเดิมที่ใช้ไฟล์นี้ยังเปิดได้)`)) return;
    try {
      await api.deleteAsset(a.id);
      await loadShop();
    } catch (e) {
      reportError(e);
    }
  };

  const cats = (list: Array<{ category: LibraryCategory }>) => ['all', ...new Set(list.map((x) => x.category))] as Array<LibraryCategory | 'all'>;
  const presets = tab === 'frame' ? FRAME_PRESETS : tab === 'background' ? BACKGROUND_PRESETS : [];
  const shown = presets.filter((p) => cat === 'all' || p.category === cat);

  return (
    <Modal title="คลังกรอบรูป · ฉากหลัง · ชุด" onClose={close} width={920} footer={<>
      <span className="muted small" style={{ marginRight: 'auto' }}>
        {ed ? `ใช้กับงาน: ${doc?.name} (${doc?.size.widthMm}×${doc?.size.heightMm} มม.)` : 'ยังไม่มีงานที่เปิดอยู่ — สร้างหรือเปิดงานก่อนจึงจะใส่ลงงานได้'}
      </span>
      {!ed && (
        <button className="btn" onClick={() => useApp.getState().openDialog('new')}>
          สร้างงานใหม่…
        </button>
      )}
      <button className="btn primary" onClick={close}>
        ปิด
      </button>
    </>}>
      <div className="row" style={{ marginBottom: 10 }}>
        <div className="seg">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => (setTab(t.id), setCat('all'))}>
              {t.label}
            </button>
          ))}
        </div>
        {presets.length > 0 && (
          <div className="seg small">
            {cats(presets).map((c) => (
              <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>
                {c === 'all' ? 'ทั้งหมด' : LIBRARY_CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>
        )}
        {tab === 'frame' && doc && doc.bleedMm > 0 && (
          <label className="check small">
            <input type="checkbox" checked={bleed} onChange={(e) => setBleed(e.target.checked)} /> กรอบเลยถึงระยะตัดตก ({doc.bleedMm} มม.)
          </label>
        )}
      </div>

      {presets.length > 0 && (
        <>
          <h4 className="lib-h">แบบสำเร็จรูป {tab === 'frame' ? '(รูปทรงเวกเตอร์ ปรับตามขนาดงาน)' : '(สีจริง ไม่แตกทุกขนาด)'}</h4>
          <div className="lib-grid">
            {tab === 'frame'
              ? (shown as FramePreset[]).map((p) => (
                  <button key={p.id} className="lib-item" title={`ใส่${p.label}`} onClick={() => void applyFrame(p)}>
                    {thumbs[p.id] ? <img src={thumbs[p.id]} alt={p.label} /> : <div className="lib-swatch" />}
                    <span>{p.label}</span>
                  </button>
                ))
              : (shown as BackgroundPreset[]).map((p) => (
                  <button key={p.id} className="lib-item" title={`ตั้งฉากหลัง ${p.label}`} onClick={() => applyBackground(p)}>
                    <div className="lib-swatch" style={{ background: fillToCss(p.fill) }} />
                    <span>{p.label}</span>
                  </button>
                ))}
          </div>
        </>
      )}

      <div className="row" style={{ marginTop: 12 }}>
        <h4 className="lib-h" style={{ margin: 0 }}>
          {tab === 'frame' ? 'กรอบของร้าน (PNG ตรงกลางโปร่งใส)' : tab === 'background' ? 'ภาพฉากหลังของร้าน' : 'ภาพชุดของร้าน (PNG พื้นโปร่งใส)'}
        </h4>
        <span className="spacer" />
        <button className="btn small primary" onClick={() => void upload()}>
          + อัปโหลดเข้าคลัง
        </button>
      </div>
      {!user ? (
        <p className="muted small">คลังกลางของร้านต้องเข้าสู่ระบบ (ไฟล์ที่อัปโหลดใช้ร่วมกันได้ทุกเครื่อง)</p>
      ) : shop.length === 0 ? (
        <p className="muted small">ยังไม่มีไฟล์ในคลังนี้</p>
      ) : (
        <div className="lib-grid">
          {shop.map((a) => (
            <div key={a.id} className="lib-item shop" title={`${a.name}\n${a.width ?? '?'}×${a.height ?? '?'} px`}>
              {shopThumbs[a.id] ? <img src={shopThumbs[a.id]} alt={a.name} /> : <div className="lib-swatch" />}
              <span>{a.name}</span>
              <div className="row">
                <button className="btn tiny" onClick={() => void applyShop(a)}>
                  {tab === 'background' ? 'ตั้งเป็นพื้นหลัง' : 'วางลงงาน'}
                </button>
                <button className="btn tiny" onClick={() => void remove(a)}>
                  ลบ
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {tab === 'outfit' && <p className="muted small">คลังชุดใช้เก็บและวางภาพชุดลงงานด้วยตนเอง — ยังไม่มีระบบเปลี่ยนชุดอัตโนมัติด้วย AI (ต้องตั้งค่า Image Provider ก่อน)</p>}
    </Modal>
  );
}
