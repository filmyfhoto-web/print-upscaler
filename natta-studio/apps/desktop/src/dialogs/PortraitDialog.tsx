import { useEffect, useRef, useState } from 'react';
import {
  alphaBounds,
  BACKGROUND_PRESETS,
  backgroundFill,
  buildPortraitDocument,
  fillToCss,
  FRAME_PRESETS,
  PORTRAIT_MODES,
  PORTRAIT_SIZES,
  portraitMode,
  portraitAiOutfits,
  type AssetInfo,
  type PortraitImage,
  type PortraitMode,
} from '@natta/shared';
import { Modal } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { assets, type StoredAsset } from '../lib/assets';
import { aiPortraitAsset, processAsset } from '../lib/imagetools';
import { api } from '../lib/api';
import { pickFile } from '../lib/platform';
import { renderPreview } from '../editor/export';

const MAX_FILE_MB = 20;

/** ตัดขอบโปร่งใสของภาพ (คำนวณจากภาพย่อ แล้วขยายพิกัดกลับ + เผื่อขอบเล็กน้อย) */
async function trimmed(a: StoredAsset): Promise<PortraitImage> {
  const base: PortraitImage = { src: `asset:${a.id}`, naturalWidth: a.width, naturalHeight: a.height };
  try {
    const img = new Image();
    img.src = a.url;
    await img.decode();
    const k = Math.min(1, 512 / Math.max(a.width, a.height));
    const w = Math.max(1, Math.round(a.width * k));
    const h = Math.max(1, Math.round(a.height * k));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);
    const b = alphaBounds(ctx.getImageData(0, 0, w, h).data, w, h);
    if (!b) return base;
    const pad = 2;
    const x = Math.max(0, Math.floor((b.x - pad) / k));
    const y = Math.max(0, Math.floor((b.y - pad) / k));
    const x2 = Math.min(a.width, Math.ceil((b.x + b.width + pad) / k));
    const y2 = Math.min(a.height, Math.ceil((b.y + b.height + pad) / k));
    return { ...base, crop: { x, y, width: x2 - x, height: y2 - y } };
  } catch {
    return base;
  }
}

/**
 * จัดภาพบุคคล: ภาพรับปริญญา / เปลี่ยนชุด / ภาพหน้าศพ
 * ตัดคนออกจากฉากด้วย AI ในเครื่อง (MODNet — ใบหน้าเดิม 100% ไม่มีค่าใช้จ่าย) → ฉาก + กรอบ + ชุดจากคลังของร้าน + ข้อความจริง → งานแก้ไขได้ทุกชิ้น
 * ไม่สร้างใบหน้าใหม่: ชุดเป็นภาพ PNG ของร้านวางทับ หรือให้ AI ของร้านวาดชุดเฉพาะลำตัวใต้คอ (ศีรษะเป็นพิกเซลเดิม)
 */
export function PortraitDialog() {
  const close = useApp((s) => s.closeDialog);
  const openTab = useApp((s) => s.openTab);
  const toast = useApp((s) => s.toast);
  const user = useApp((s) => s.user);
  const props = useApp((s) => s.dialogProps);
  const [mode, setMode] = useState<PortraitMode>((props.mode as PortraitMode) ?? 'graduation');
  const info = portraitMode(mode);
  const [sizeId, setSizeId] = useState(info.sizeId);
  const [bgId, setBgId] = useState(info.backgroundId);
  const [frameId, setFrameId] = useState<string | null>(info.frameId);
  const [lines, setLines] = useState<string[]>(info.lineHints.map(() => ''));
  const pickMode = (m: PortraitMode) => {
    const i = portraitMode(m);
    setMode(m);
    setSizeId(i.sizeId);
    setBgId(i.backgroundId);
    setFrameId(i.frameId);
    setLines(i.lineHints.map(() => ''));
  };

  const [photo, setPhoto] = useState<StoredAsset | null>(null);
  const [person, setPerson] = useState<PortraitImage | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [cutErr, setCutErr] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [outfits, setOutfits] = useState<Array<AssetInfo & { thumb?: string }>>([]);
  const [outfitId, setOutfitId] = useState<string | null>(null);
  const [outfit, setOutfit] = useState<PortraitImage | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  // AI สวมชุด (ใช้ AI ของร้าน — ศีรษะ/ใบหน้าเป็นพิกเซลเดิม)
  const [original, setOriginal] = useState<StoredAsset | null>(null);
  const [aiOutfit, setAiOutfit] = useState('gown-gold');
  const [aiExtra, setAiExtra] = useState('');
  const [aiConsent, setAiConsent] = useState(false);
  const aiChoices = portraitAiOutfits().filter((o) => (mode === 'graduation' ? o.category === 'gown' : mode === 'memorial' ? ['mourning', 'suit', 'thai', 'white', 'civil'].includes(o.category) : true));
  useEffect(() => {
    if (!aiChoices.some((o) => o.id === aiOutfit)) setAiOutfit(aiChoices[0]?.id ?? 'suit-navy');
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const dressWithAi = async () => {
    const src = original ?? photo;
    if (!src) return;
    setBusy('AI กำลังสวมชุด (ศีรษะและใบหน้าคงเดิม)…');
    try {
      const r = await aiPortraitAsset(src.id, { task: 'outfit', outfitId: aiOutfit, extra: aiExtra, sendPhotosToAi: aiConsent });
      setOriginal(src);
      setPhoto(r.asset);
      await chooseOutfit(null);
      toast('success', `สวมชุดด้วย AI แล้ว — ${r.notes[0] ?? 'ตรวจผลก่อนพิมพ์'}`);
      setBusy(null);
      void cut(r.asset);
    } catch (e) {
      setBusy(null);
      reportError(e, 'AI สวมชุดไม่สำเร็จ');
    }
  };
  const revertOriginal = () => {
    if (!original) return;
    setPhoto(original);
    setOriginal(null);
    void cut(original);
  };

  // ตัดคนออกจากฉากทันทีที่ได้รูป
  const cut = async (a: StoredAsset) => {
    setPerson(null);
    setCutErr(null);
    setBusy('กำลังตัดคนออกจากฉากด้วย AI ในเครื่อง (ไม่ส่งรูปออกภายนอก)…');
    try {
      const out = await processAsset(a.id, [{ op: 'removeBackgroundAi' }], `${a.name.replace(/\.[^.]+$/, '')}-ตัดฉาก.png`);
      setPerson(await trimmed(out));
    } catch (e) {
      setCutErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const useFile = async (f: File | Blob | undefined, name = 'ภาพบุคคล') => {
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return reportError(new Error('รองรับเฉพาะไฟล์ JPG, PNG, WebP'));
    if (f.size > MAX_FILE_MB * 1024 * 1024) return reportError(new Error(`ไฟล์ใหญ่เกิน ${MAX_FILE_MB} MB`));
    try {
      const ext = f.type === 'image/jpeg' ? 'jpg' : f.type.split('/')[1];
      const a = await assets.addLocal(f, f instanceof File && f.name ? f.name : `${name}.${ext}`);
      setOriginal(null);
      setPhoto(a);
      void cut(a);
    } catch (e) {
      reportError(e, 'เปิดรูปไม่สำเร็จ');
    }
  };
  const choose = async () => {
    const [f] = await pickFile('image/png,image/jpeg,image/webp');
    await useFile(f);
  };
  // เปิดจาก "ทำอะไรกับภาพนี้"
  const initAsset = props.assetId as string | undefined;
  useEffect(() => {
    if (!initAsset) return;
    void assets
      .load(initAsset)
      .then((a) => {
        setPhoto(a);
        void cut(a);
      })
      .catch((e) => reportError(e, 'เปิดรูปไม่สำเร็จ'));
  }, [initAsset]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files ?? []).find((x) => x.type.startsWith('image/'));
      if (!f || busy) return;
      e.preventDefault();
      void useFile(f, 'ภาพจากคลิปบอร์ด');
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  // คลังชุดของร้าน (ต้องเข้าสู่ระบบ)
  const loadOutfits = async () => {
    if (!user) return setOutfits([]);
    try {
      const list = await api.listAssets('outfit');
      setOutfits(list);
      for (const a of list) {
        const thumb = await api.fetchAssetThumb(a.id).catch(() => undefined);
        setOutfits((o) => o.map((x) => (x.id === a.id ? { ...x, thumb } : x)));
      }
    } catch (e) {
      reportError(e, 'โหลดคลังชุดไม่สำเร็จ');
    }
  };
  useEffect(() => {
    void loadOutfits();
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  const chooseOutfit = async (id: string | null, local?: StoredAsset) => {
    setOutfitId(id);
    if (!id) return setOutfit(null);
    try {
      setOutfit(await trimmed(local ?? (await assets.load(id))));
    } catch (e) {
      setOutfitId(null);
      reportError(e, 'เปิดภาพชุดไม่สำเร็จ');
    }
  };
  const addOutfitFile = async () => {
    const [f] = await pickFile('image/png,image/webp');
    if (!f) return;
    try {
      if (user) {
        const info = await api.uploadAsset(f, 'outfit');
        await loadOutfits();
        await chooseOutfit(info.id);
        toast('success', 'เพิ่มชุดเข้าคลังของร้านแล้ว');
      } else {
        const a = await assets.addLocal(f, f.name);
        await chooseOutfit(a.id, a);
      }
    } catch (e) {
      reportError(e, 'เพิ่มชุดไม่สำเร็จ');
    }
  };

  const size = PORTRAIT_SIZES.find((s) => s.id === sizeId) ?? PORTRAIT_SIZES[0]!;
  const build = () =>
    person
      ? buildPortraitDocument({
          mode,
          name: `${info.title}${lines[0]?.trim() ? ` ${lines[0].trim()}` : ''}`,
          widthMm: size.widthMm,
          heightMm: size.heightMm,
          person,
          background: backgroundFill(bgId),
          frameId,
          outfit,
          lines,
        })
      : null;

  // ภาพตัวอย่าง (หน่วงเล็กน้อยระหว่างพิมพ์)
  const seq = useRef(0);
  useEffect(() => {
    const doc = build();
    if (!doc) return setPreview(null);
    const my = ++seq.current;
    const t = setTimeout(() => {
      void renderPreview(doc, 700)
        .then((url) => {
          if (my === seq.current) setPreview((old) => (old && URL.revokeObjectURL(old), url));
        })
        .catch(() => undefined);
    }, 250);
    return () => clearTimeout(t);
  }, [person, outfit, sizeId, bgId, frameId, lines, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const create = () => {
    const doc = build();
    if (!doc) return;
    openTab(doc);
    close();
    toast('success', outfit ? 'สร้างงานแล้ว — ลากภาพชุดให้พอดีคอ/ไหล่ แล้วส่งออกได้เลย' : 'สร้างงานแล้ว — แก้ข้อความ/ตำแหน่งต่อได้ทุกชิ้น');
  };

  const bgs = BACKGROUND_PRESETS.filter((b) => b.category === mode || b.category === 'general' || b.category === 'id');
  const frames = FRAME_PRESETS.filter((f) => f.category === mode || f.category === 'general');

  return (
    <Modal
      title="จัดภาพบุคคล — รับปริญญา / เปลี่ยนชุด / หน้าศพ"
      onClose={close}
      width={1100}
      footer={
        <>
          <span className="muted small" style={{ marginRight: 'auto' }}>
            {busy ?? (person ? `${size.label} · 300 DPI — เปิดเป็นงานแล้วแก้ต่อได้ทุกชิ้น` : 'เลือกรูปบุคคลเพื่อเริ่ม')}
          </span>
          <button className="btn" onClick={close}>
            ปิด
          </button>
          <button className="btn primary" disabled={!person || !!busy} onClick={create}>
            สร้างงาน
          </button>
        </>
      }
    >
      <div className="portrait">
        <div
          className={`portrait-view${dragOver ? ' drag-over' : ''}`}
          onDragOver={(e) => {
            if (!Array.from(e.dataTransfer.types).includes('Files')) return;
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (!busy) void useFile(e.dataTransfer.files[0]);
          }}
        >
          {preview && person ? (
            <img src={preview} alt="ตัวอย่างงาน" style={{ aspectRatio: `${size.widthMm} / ${size.heightMm}` }} />
          ) : photo ? (
            <div className="portrait-wait">
              <img src={photo.url} alt="รูปที่เลือก" />
              <p className={cutErr ? 'warn' : 'muted small'}>{cutErr ? `ตัดฉากไม่สำเร็จ: ${cutErr}` : (busy ?? 'กำลังเตรียมภาพ…')}</p>
              {cutErr && (
                <button className="btn" onClick={() => void cut(photo)}>
                  ลองอีกครั้ง
                </button>
              )}
            </div>
          ) : (
            <div className="idphoto-empty">
              <button className="btn primary" onClick={() => void choose()}>
                เลือกรูปบุคคล
              </button>
              <b>หรือลากภาพมาวาง · วางจากคลิปบอร์ดด้วย Ctrl+V</b>
              <p className="muted small">JPG, PNG, WebP ไม่เกิน {MAX_FILE_MB} MB · รูปครึ่งตัวหน้าตรงได้ผลดีที่สุด</p>
            </div>
          )}
          {photo && (
            <button className="btn" onClick={() => void choose()} disabled={!!busy}>
              เปลี่ยนรูป
            </button>
          )}
        </div>

        <div className="portrait-side">
          <div className="seg pills">
            {PORTRAIT_MODES.map((m) => (
              <button key={m.id} className={mode === m.id ? 'on' : ''} onClick={() => pickMode(m.id)}>
                {m.title}
              </button>
            ))}
          </div>

          <h4 className="vec-h">ขนาดภาพ</h4>
          <div className="chips">
            {PORTRAIT_SIZES.map((s) => (
              <button key={s.id} className={`chip${sizeId === s.id ? ' on' : ''}`} onClick={() => setSizeId(s.id)}>
                {s.label}
              </button>
            ))}
          </div>

          <h4 className="vec-h">ฉากหลัง</h4>
          <div className="portrait-bgs">
            {bgs.map((b) => (
              <button key={b.id} title={b.label} aria-label={b.label} aria-pressed={bgId === b.id} className={bgId === b.id ? 'on' : ''} style={{ background: fillToCss(b.fill) }} onClick={() => setBgId(b.id)} />
            ))}
          </div>

          <h4 className="vec-h">กรอบ</h4>
          <div className="chips">
            <button className={`chip${!frameId ? ' on' : ''}`} onClick={() => setFrameId(null)}>
              ไม่มีกรอบ
            </button>
            {frames.map((f) => (
              <button key={f.id} className={`chip${frameId === f.id ? ' on' : ''}`} onClick={() => setFrameId(f.id)}>
                {f.label}
              </button>
            ))}
          </div>

          <h4 className="vec-h">
            ชุด <span className="muted small">(ภาพ PNG พื้นโปร่งใสของร้าน วางทับ แล้วลากปรับให้พอดี)</span>
          </h4>
          <div className="portrait-outfits">
            <button className={!outfitId ? 'on' : ''} onClick={() => void chooseOutfit(null)}>
              ชุดเดิม
            </button>
            {outfits.map((o) => (
              <button key={o.id} className={outfitId === o.id ? 'on' : ''} title={o.name} onClick={() => void chooseOutfit(o.id)}>
                {o.thumb ? <img src={o.thumb} alt={o.name} /> : o.name}
              </button>
            ))}
            <button className="add" onClick={() => void addOutfitFile()}>
              ＋ {user ? 'เพิ่มชุดเข้าคลัง' : 'เลือกไฟล์ชุด'}
            </button>
          </div>
          {!user && <p className="muted small">เข้าสู่ระบบเพื่อใช้คลังชุดกลางของร้าน (ตอนนี้เลือกไฟล์ชุดจากเครื่องได้)</p>}

          <h4 className="vec-h">
            สวมชุดด้วย AI <span className="muted small">(มีค่าใช้จ่ายตามงบ AI · ศีรษะ/ใบหน้าเดิม 100%)</span>
          </h4>
          <div className="row">
            <select value={aiOutfit} onChange={(e) => setAiOutfit(e.target.value)} style={{ flex: 1 }}>
              {aiChoices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <input value={aiExtra} onChange={(e) => setAiExtra(e.target.value)} placeholder="รายละเอียดเพิ่ม เช่น แถบครุยสีชมพู (ไม่ต้องใส่ชื่อลูกค้า)" />
          <label className="check">
            <input type="checkbox" checked={aiConsent} onChange={(e) => setAiConsent(e.target.checked)} /> ยินยอมส่งรูปนี้ให้ AI
          </label>
          <div className="row">
            <button className="btn" disabled={!photo || !aiConsent || !!busy || !user} onClick={() => void dressWithAi()}>
              ✨ สวมชุดด้วย AI
            </button>
            {original && (
              <button className="btn" disabled={!!busy} onClick={revertOriginal}>
                ใช้ภาพต้นฉบับ
              </button>
            )}
          </div>
          {!user && <p className="muted small">เข้าสู่ระบบเพื่อใช้ AI ของร้าน</p>}

          <h4 className="vec-h">ข้อความ</h4>
          {info.lineHints.map((hint, i) => (
            <input key={`${mode}-${i}`} lang="th" value={lines[i] ?? ''} placeholder={hint} onChange={(e) => setLines((l) => l.map((x, j) => (j === i ? e.target.value : x)))} />
          ))}
          <p className="muted small">ตัวหนังสือเป็นตัวอักษรจริง ใช้ตามที่พิมพ์ทุกตัว · เว้นว่างได้</p>

          <p className="muted small">
            ตัดคนด้วย AI ในเครื่อง ไม่มีค่าใช้จ่าย ใบหน้าเป็นพิกเซลเดิม 100% (ไม่สร้างใบหน้าใหม่) · ชุดมี 2 แบบ: ภาพ PNG ของร้านวางทับ (ฟรี ลากปรับเอง) หรือ "สวมชุดด้วย AI" (AI วาดเฉพาะลำตัวใต้คอ แล้ววางศีรษะเดิมทับกลับ) — ตรวจรอยต่อคอเสื้อก่อนพิมพ์
          </p>
        </div>
      </div>
    </Modal>
  );
}
