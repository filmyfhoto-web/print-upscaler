import { useEffect, useState, type ReactNode } from 'react';
import { Modal } from '../components/ui';
import { useApp, reportError } from '../store/app';
import { assets, type StoredAsset } from '../lib/assets';
import { processAsset } from '../lib/imagetools';
import { bridge, downloadBlob, pickFile } from '../lib/platform';
import { openAssetForEditing } from '../commands';

/**
 * "ทำอะไรกับภาพนี้" — ลากภาพมาวางครั้งเดียว แล้วเลือกงาน ระบบเปิดเครื่องมือจริงพร้อมภาพนั้นให้ทันที
 * (ทุกการ์ดเรียกฟังก์ชันที่มีอยู่จริง ไม่มีขั้นตอนจำลอง)
 */
const MAX_FILE_MB = 20;

type CardId = 'sign' | 'photo' | 'restore' | 'text' | 'edit' | 'removeBg' | 'vector' | 'idPhoto' | 'portrait' | 'diecut';
interface Card {
  id: CardId;
  title: string;
  desc: string;
  icon: ReactNode;
  tag?: string;
}

const I = (d: string) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

const CARDS: Card[] = [
  { id: 'sign', title: 'ขยายงานป้าย', desc: 'ตัวหนังสือ โลโก้ งานกราฟิก ไวนิล — คมพอดีขนาดป้ายและ DPI', icon: I('M3 4h18v12H3zM8 20h8M12 16v4M7 8h10M7 12h6') },
  { id: 'photo', title: 'ขยายภาพถ่าย', desc: 'คน สินค้า อาหาร วิว — คมเป็นธรรมชาติ รักษาใบหน้าเดิม', icon: I('M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9.5h.01') },
  { id: 'restore', title: 'รีทัชภาพเก่าให้ใหม่', desc: 'ลบฝุ่น รอยขีด แก้สีซีด/อมเหลือง ลดเกรน อัตโนมัติ', icon: I('M3 12a9 9 0 1 0 3-6.7M3 4v5h5M9 12l2 2 4-4') },
  { id: 'text', title: 'แก้ข้อความในภาพ', desc: 'แก้เบอร์โทร ชื่อ ราคา — เป็นตัวอักษรจริง คมทุกตัว ไม่ใช้ AI วาด', icon: I('M4 7V5h16v2M9 19h6M12 5v14') },
  { id: 'edit', title: 'แต่งภาพ / แก้บางส่วน', desc: 'ปรับแสง สี ความคม ขยายพื้นหลัง · ลบสิ่งรบกวนด้วย AI (ต้องตั้งค่า AI)', icon: I('M15 4l5 5L9 20H4v-5zM13 6l5 5') },
  { id: 'removeBg', title: 'ตัดฉากหลัง', desc: 'AI ตัดคนออกจากฉาก ได้ PNG พื้นโปร่งใสขนาดเท่าเดิม', icon: I('M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M12 8a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M7.5 17c1-2 2.6-3 4.5-3s3.5 1 4.5 3'), tag: 'ไม่มีค่าใช้จ่าย' },
  { id: 'vector', title: 'แปลงโลโก้เป็นเวกเตอร์', desc: 'โลโก้/กราฟิกสีเรียบ → SVG ขยายเท่าไรก็ไม่แตก', icon: I('M5 19L19 5M5 19a2 2 0 1 1-.01 0M19 5a2 2 0 1 1-.01 0M5 5h6M13 19h6'), tag: 'ไม่มีค่าใช้จ่าย' },
  { id: 'idPhoto', title: 'ทำรูปติดบัตร', desc: 'ครอปตามขนาด เปลี่ยนสีฉาก จัดหลายรูปต่อแผ่นพร้อมเส้นตัด', icon: I('M4 5h16v14H4zM9 10a2 2 0 1 0 0 .01M6.5 16c.6-1.5 1.5-2.2 2.5-2.2s1.9.7 2.5 2.2M14 9h4M14 13h4') },
  { id: 'portrait', title: 'รับปริญญา / หน้าศพ / เปลี่ยนชุด', desc: 'ตัดคนวางบนฉาก ใส่กรอบ ชุดจากคลัง และชื่อ — ใบหน้าเดิม 100%', icon: I('M12 3l9 4-9 4-9-4zM7 9v4c0 1.5 2.2 3 5 3s5-1.5 5-3V9M21 7v5'), tag: 'ไม่มีค่าใช้จ่าย' },
  { id: 'diecut', title: 'ทำสติกเกอร์ไดคัท', desc: 'สร้างเส้นตัดตามรูปทรงภาพ / มุมมน / วงรี พร้อมขอบขาว', icon: I('M12 3l2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8z') },
];

export function ImageHubDialog() {
  const close = useApp((s) => s.closeDialog);
  const openDialog = useApp((s) => s.openDialog);
  const [photo, setPhoto] = useState<StoredAsset | null>(null);
  const [cutout, setCutout] = useState<StoredAsset | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [picked, setPicked] = useState<CardId | null>(null);
  // ภาพที่ลากมาวางจากหน้าแรก
  const initAsset = useApp((s) => s.dialogProps.assetId as string | undefined);
  useEffect(() => {
    if (!initAsset) return;
    void assets
      .load(initAsset)
      .then(setPhoto)
      .catch((e) => reportError(e, 'เปิดรูปไม่สำเร็จ'));
  }, [initAsset]);

  const useFile = async (f: File | Blob | undefined, name = 'ภาพ'): Promise<StoredAsset | null> => {
    if (!f) return null;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) {
      reportError(new Error('รองรับเฉพาะไฟล์ JPG, PNG, WebP'));
      return null;
    }
    if (f.size > MAX_FILE_MB * 1024 * 1024) {
      reportError(new Error(`ไฟล์ใหญ่เกิน ${MAX_FILE_MB} MB`));
      return null;
    }
    try {
      const ext = f.type === 'image/jpeg' ? 'jpg' : f.type.split('/')[1];
      const a = await assets.addLocal(f, f instanceof File && f.name ? f.name : `${name}.${ext}`);
      setPhoto(a);
      setCutout(null);
      return a;
    } catch (e) {
      reportError(e, 'เปิดรูปไม่สำเร็จ');
      return null;
    }
  };
  const choose = async () => {
    const [f] = await pickFile('image/png,image/jpeg,image/webp');
    return useFile(f);
  };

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

  const go = async (id: CardId) => {
    setPicked(id);
    const a = photo ?? (await choose());
    if (!a) return;
    const base = a.name.replace(/\.[^.]+$/, '') || 'ภาพ';
    try {
      switch (id) {
        case 'sign':
          return openDialog('upscale', { assetId: a.id, kind: 'sign' });
        case 'photo':
          return openDialog('upscale', { assetId: a.id, kind: 'photo' });
        case 'restore':
          return openDialog('restore', { assetId: a.id });
        case 'vector':
          return openDialog('vectorize', { assetId: a.id });
        case 'idPhoto':
          return openDialog('idPhoto', { assetId: a.id });
        case 'portrait':
          return openDialog('portrait', { assetId: a.id });
        case 'text': {
          // ป้าย/กราฟิก: ไม่ใช่ภาพบุคคล จึงไม่ล็อก "รักษาภาพบุคคลต้นฉบับ"
          const layerId = openAssetForEditing(a, a.name, { preserveOriginal: false, role: 'graphic' });
          return openDialog('textReplace', { layerId });
        }
        case 'diecut': {
          const layerId = openAssetForEditing(a, a.name, { preserveOriginal: false, role: 'graphic' });
          return openDialog('diecut', { layerId });
        }
        case 'edit':
          openAssetForEditing(a, a.name);
          return close();
        case 'removeBg': {
          setBusy('กำลังตัดฉากหลังด้วย AI (ในเครื่อง ไม่ส่งภาพออกภายนอก)…');
          try {
            setCutout(await processAsset(a.id, [{ op: 'removeBackgroundAi' }], `${base}-ตัดฉาก.png`));
          } finally {
            setBusy(null);
          }
          return;
        }
      }
    } catch (e) {
      reportError(e);
    }
  };

  const download = async () => {
    if (!cutout) return;
    try {
      if (bridge) await bridge.saveFile(await cutout.blob.arrayBuffer(), cutout.name, 'PNG', ['png']);
      else downloadBlob(cutout.blob, cutout.name);
    } catch (e) {
      reportError(e);
    }
  };

  const shown = cutout ?? photo;
  return (
    <Modal title="เริ่มจากภาพ" onClose={close} width={1080}>
      <div className="hub">
        <div
          className={`hub-drop${dragOver ? ' over' : ''}${shown ? ' has' : ''}`}
          onDragOver={(e) => {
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
          {shown ? (
            <>
              <div className={`hub-preview${cutout ? ' checker' : ''}`}>
                <img src={shown.url} alt={shown.name} />
              </div>
              <div className="hub-meta">
                <b title={shown.name}>{shown.name}</b>
                <span className="muted small">
                  {shown.width}×{shown.height} px{cutout ? ' · พื้นโปร่งใส' : ''}
                </span>
              </div>
              {cutout ? (
                <div className="row">
                  <button className="btn primary" onClick={() => void download()}>
                    ดาวน์โหลด PNG
                  </button>
                  <button
                    className="btn"
                    onClick={() => {
                      openAssetForEditing(cutout, cutout.name);
                      close();
                    }}
                  >
                    เปิดเป็นงาน
                  </button>
                  <button className="btn" onClick={() => setCutout(null)}>
                    กลับไปภาพเดิม
                  </button>
                </div>
              ) : (
                <div className="row">
                  <button className="btn" disabled={!!busy} onClick={() => void choose()}>
                    เปลี่ยนภาพ
                  </button>
                  <span className="muted small">หรือลากภาพใหม่มาวางทับ · Ctrl+V</span>
                </div>
              )}
            </>
          ) : (
            <button className="hub-empty" onClick={() => void choose()}>
              <span className="hub-up">
                <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M12 15V4M7 9l5-5 5 5M4 15v4h16v-4" />
                </svg>
              </span>
              <b>ลากภาพมาวาง หรือคลิกเลือกไฟล์</b>
              <span className="muted small">JPG, PNG, WebP ไม่เกิน {MAX_FILE_MB} MB · วางจากคลิปบอร์ดด้วย Ctrl+V ก็ได้</span>
            </button>
          )}
          {busy && <div className="hub-busy">{busy}</div>}
        </div>

        <div className="hub-side">
          <h3>ทำอะไรกับภาพนี้</h3>
          {!photo && <p className="muted small">เลือกงานได้เลย — ถ้ายังไม่มีภาพ ระบบจะให้เลือกไฟล์ก่อน</p>}
          <div className="hub-cards">
            {CARDS.map((c) => (
              <button key={c.id} className={`hub-card${picked === c.id ? ' on' : ''}`} disabled={!!busy} onClick={() => void go(c.id)}>
                <span className="hub-ico">{c.icon}</span>
                <span className="hub-txt">
                  <b>
                    {c.title}
                    {c.tag && <span className="hub-tag">{c.tag}</span>}
                  </b>
                  <span>{c.desc}</span>
                </span>
              </button>
            ))}
          </div>
          <p className="muted small">
            ภาพอยู่ในเครื่องนี้จนกว่าจะเลือกงานที่ต้องใช้เซิร์ฟเวอร์ (โหมดเว็บต้องเข้าสู่ระบบสำหรับการประมวลผลภาพ) · ไม่มีการส่งภาพให้ AI ภายนอกจากหน้านี้
          </p>
        </div>
      </div>
    </Modal>
  );
}
